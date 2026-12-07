import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentBackendId } from './backend.js';
import {
  listAgentBackendStatuses,
  resolveBackendExecutable,
  type AgentBackendStatus,
} from './backends/cli-status.js';
import { resolveBin } from './backends/cli-process.js';
import { toSpawnableCli } from './backends/spawnable-cli.js';

const execFileAsync = promisify(execFile);

export type PlanKind =
  | 'free'
  | 'pro'
  | 'team'
  | 'api'
  | 'chatgpt'
  | 'demo'
  | 'unknown';

export type UsageBucket = {
  id: string;
  label: string;
  /** 0–100 quanto já foi consumido. */
  usedPercent: number;
  remainingFraction: number | null;
  resetAt: string | null;
  window: string | null;
  description: string | null;
};

export type ProviderAccountUsage = {
  provider: AgentBackendId;
  label: string;
  ready: boolean;
  planLabel: string;
  planKind: PlanKind;
  updatedAt: string;
  source: 'live' | 'inferred' | 'unavailable';
  detail: string | null;
  buckets: UsageBucket[];
};

export type AccountUsageSnapshot = {
  updatedAt: string;
  providers: ProviderAccountUsage[];
};

type AgyUsagePayload = {
  command?: {
    data?: {
      description?: string;
      groups?: Array<{
        name?: string;
        description?: string;
        buckets?: Array<{
          id?: string;
          name?: string;
          description?: string;
          window?: string;
          remaining_fraction?: number;
          reset_time?: string;
        }>;
      }>;
    };
  };
};

type ClaudeRateLimitInfo = {
  status?: string;
  resetsAt?: number;
  rateLimitType?: string;
  unifiedWindows?: Record<
    string,
    { utilization?: number; resetsAt?: number } | undefined
  >;
};

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function usedFromRemaining(remaining: number | null | undefined): number {
  if (remaining == null || !Number.isFinite(remaining)) return 0;
  return clampPercent((1 - remaining) * 100);
}

function usedFromUtilization(utilization: number | null | undefined): number {
  if (utilization == null || !Number.isFinite(utilization)) return 0;
  return clampPercent(utilization * 100);
}

function epochToIso(epoch: number | null | undefined): string | null {
  if (epoch == null || !Number.isFinite(epoch)) return null;
  // CLI manda segundos; aceita ms se vier grande.
  const ms = epoch > 1e12 ? epoch : epoch * 1000;
  return new Date(ms).toISOString();
}

async function runCliCapture(
  resolved: string,
  args: string[],
  options?: { timeoutMs?: number; env?: NodeJS.ProcessEnv },
): Promise<string> {
  const spawnable = toSpawnableCli(resolved, args);
  const timeoutMs = options?.timeoutMs ?? 20_000;
  try {
    const { stdout, stderr } = await execFileAsync(
      spawnable.command,
      spawnable.args,
      {
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 4_000_000,
        env: {
          ...process.env,
          NO_COLOR: '1',
          TERM: 'dumb',
          ...options?.env,
        },
      },
    );
    return `${stdout}\n${stderr}`.trim();
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string };
    return `${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim();
  }
}

async function runCliJson(
  resolved: string,
  args: string[],
  options?: { timeoutMs?: number },
): Promise<unknown | null> {
  const text = await runCliCapture(resolved, args, options);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/** NDJSON / stream-json: junta linhas e devolve objetos parseáveis. */
export function parseNdjsonObjects(text: string): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // skip
    }
  }
  return out;
}

export function parseAgyUsagePayload(
  raw: unknown,
  base: Omit<ProviderAccountUsage, 'buckets' | 'source' | 'detail'> & {
    detail?: string | null;
  },
): ProviderAccountUsage {
  const payload = raw as AgyUsagePayload;
  const groups = payload.command?.data?.groups ?? [];
  const buckets: UsageBucket[] = [];
  for (const group of groups) {
    const groupName = group.name?.trim() || 'Grupo';
    for (const bucket of group.buckets ?? []) {
      const remaining =
        typeof bucket.remaining_fraction === 'number'
          ? bucket.remaining_fraction
          : null;
      buckets.push({
        id: bucket.id || `${groupName}-${bucket.window || buckets.length}`,
        label: `${shortGroup(groupName)} · ${shortWindow(bucket.window, bucket.name)}`,
        usedPercent: usedFromRemaining(remaining),
        remainingFraction: remaining,
        resetAt: bucket.reset_time ?? null,
        window: bucket.window ?? null,
        description: bucket.description ?? group.description ?? null,
      });
    }
  }

  return {
    ...base,
    source: buckets.length > 0 ? 'live' : 'unavailable',
    detail:
      buckets.length > 0
        ? payload.command?.data?.description?.slice(0, 280) ||
          base.detail ||
          null
        : 'Não foi possível ler a cota do Antigravity.',
    buckets,
  };
}

export function parseClaudeRateLimitFromStream(
  text: string,
): { buckets: UsageBucket[]; status: string | null } {
  const objects = parseNdjsonObjects(text);
  let latest: ClaudeRateLimitInfo | null = null;
  for (const item of objects) {
    if (!item || typeof item !== 'object') continue;
    const row = item as {
      type?: string;
      rate_limit_info?: ClaudeRateLimitInfo;
    };
    if (row.type === 'rate_limit_event' && row.rate_limit_info) {
      latest = row.rate_limit_info;
    }
  }
  if (!latest?.unifiedWindows) {
    return { buckets: [], status: latest?.status ?? null };
  }

  const buckets: UsageBucket[] = [];
  for (const [windowKey, window] of Object.entries(latest.unifiedWindows)) {
    if (!window) continue;
    const utilization =
      typeof window.utilization === 'number' ? window.utilization : null;
    buckets.push({
      id: `claude-${windowKey}`,
      label: `Claude · ${shortWindow(windowKey, windowKey)}`,
      usedPercent: usedFromUtilization(utilization),
      remainingFraction:
        utilization == null ? null : Math.max(0, 1 - utilization),
      resetAt: epochToIso(window.resetsAt),
      window: windowKey,
      description: latest.status
        ? `status: ${latest.status}`
        : null,
    });
  }
  return { buckets, status: latest.status ?? null };
}

export function parseCodexDoctorAuth(
  raw: unknown,
): { mode: 'chatgpt' | 'api' | 'unknown'; summary: string | null } {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'unknown', summary: null };
  }
  const checks = (raw as { checks?: Record<string, unknown> }).checks;
  const auth = checks?.['auth.credentials'] as
    | {
        summary?: string;
        details?: Record<string, unknown>;
      }
    | undefined;
  const modeRaw = String(
    auth?.details?.['stored auth mode'] ??
      auth?.details?.auth_mode ??
      '',
  ).toLowerCase();
  if (modeRaw.includes('chatgpt')) {
    return { mode: 'chatgpt', summary: auth?.summary ?? null };
  }
  if (modeRaw.includes('api') || modeRaw.includes('key')) {
    return { mode: 'api', summary: auth?.summary ?? null };
  }
  return { mode: 'unknown', summary: auth?.summary ?? null };
}

function shortGroup(name: string): string {
  if (/gemini/i.test(name)) return 'Gemini';
  if (/claude|gpt/i.test(name)) return 'Claude/GPT';
  return name;
}

function shortWindow(
  window: string | null | undefined,
  fallbackName: string | null | undefined,
): string {
  if (window === 'weekly' || window === 'seven_day') return 'semana';
  if (window === '5h' || window === 'five_hour') return '5 h';
  if (window === 'monthly' || window === '30d') return '30 d';
  if (window === 'seven_day_opus') return 'semana Opus';
  if (window === 'seven_day_sonnet') return 'semana Sonnet';
  return fallbackName?.replace(/Limit Remaining/i, '').trim() || 'cota';
}

function baseFromStatus(
  status: AgentBackendStatus,
  extras: Partial<ProviderAccountUsage>,
): ProviderAccountUsage {
  return {
    provider: status.id,
    label: status.label,
    ready: status.ready,
    planLabel: extras.planLabel ?? (status.ready ? 'CLI' : 'Não configurado'),
    planKind: extras.planKind ?? 'unknown',
    updatedAt: new Date().toISOString(),
    source: extras.source ?? 'inferred',
    detail: extras.detail ?? status.detail,
    buckets: extras.buckets ?? [],
  };
}

async function usageForAntigravity(
  status: AgentBackendStatus,
): Promise<ProviderAccountUsage> {
  const base = {
    provider: 'antigravity' as const,
    label: status.label,
    ready: status.ready,
    planLabel: status.ready ? 'Antigravity' : 'Não configurado',
    planKind: (status.ready ? 'pro' : 'unknown') as PlanKind,
    updatedAt: new Date().toISOString(),
    detail: status.detail,
  };
  if (!status.ready) {
    return { ...base, source: 'unavailable', buckets: [] };
  }
  const resolved =
    (await resolveBackendExecutable('antigravity')) ||
    resolveBin(['ANTIGRAVITY_BIN', 'AGY_BIN'], 'agy');
  const raw = await runCliJson(resolved, ['usage', '--json']);
  if (!raw) {
    return {
      ...base,
      source: 'unavailable',
      detail: 'agy usage não retornou dados.',
      buckets: [],
    };
  }
  return parseAgyUsagePayload(raw, base);
}

async function usageForClaude(
  status: AgentBackendStatus,
): Promise<ProviderAccountUsage> {
  if (!status.ready) {
    return baseFromStatus(status, {
      planLabel: 'Não configurado',
      planKind: 'unknown',
      source: 'unavailable',
    });
  }

  const resolved =
    (await resolveBackendExecutable('claude-code')) ||
    resolveBin(['CLAUDE_CODE_BIN', 'CLAUDE_BIN'], 'claude');

  // auth status (rápido) — tipo de conta
  let planLabel = 'Claude CLI';
  let planKind: PlanKind = 'pro';
  const authRaw = await runCliJson(resolved, ['auth', 'status'], {
    timeoutMs: 8_000,
  });
  if (authRaw && typeof authRaw === 'object') {
    const auth = authRaw as {
      loggedIn?: boolean;
      authMethod?: string;
      apiProvider?: string;
    };
    if (auth.loggedIn === false) {
      return baseFromStatus(status, {
        planLabel: 'Sem login',
        planKind: 'unknown',
        source: 'unavailable',
        detail: 'Faça `claude auth login` ou autentique na mesa.',
      });
    }
    const method = String(auth.authMethod ?? '').toLowerCase();
    if (method.includes('api') || auth.apiProvider === 'firstParty') {
      // firstParty + OAuth ainda é assinatura; api key costuma ser "apiKey"
      if (method.includes('apikey') || method.includes('api_key')) {
        planLabel = 'API key';
        planKind = 'api';
      } else {
        planLabel = 'claude.ai';
        planKind = 'pro';
      }
    }
  }

  // Probe mínimo para rate_limit_event (única cota headless).
  const probeText = await runClaudeUsageProbe(resolved);
  const { buckets, status: rateStatus } =
    parseClaudeRateLimitFromStream(probeText);

  if (buckets.length > 0) {
    return baseFromStatus(status, {
      planLabel,
      planKind,
      source: 'live',
      detail:
        rateStatus === 'rejected'
          ? 'Cota saturada (rate_limit rejected). Espere o reset ou use créditos.'
          : 'Cotas lidas do stream headless (rate_limit_event).',
      buckets,
    });
  }

  return baseFromStatus(status, {
    planLabel,
    planKind,
    source: planKind === 'api' ? 'inferred' : 'unavailable',
    detail:
      planKind === 'api'
        ? 'Conta API key: sem janelas 5h/7d no stream. Uso aparece por pedido.'
        : 'Não veio rate_limit_event. Confirme login (`claude auth status`) e tente Atualizar.',
    buckets: [],
  });
}

/**
 * Claude não tem `usage --json`; o gauge vem em stream-json.
 * stdin pipe+EOF evita hang; permission dontAsk/acceptEdits evita TTY.
 */
function runClaudeUsageProbe(resolved: string): Promise<string> {
  const spawnable = toSpawnableCli(resolved, [
    '-p',
    'ok',
    '--model',
    'haiku',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'dontAsk',
  ]);

  return new Promise((resolve) => {
    const chunks: string[] = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(chunks.join(''));
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(spawnable.command, spawnable.args, {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' },
      });
    } catch {
      resolve('');
      return;
    }

    child.stdin?.end();
    const onData = (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', () => finish());
    child.on('close', () => finish());
    setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      finish();
    }, 22_000);
  });
}

async function usageForCodex(
  status: AgentBackendStatus,
): Promise<ProviderAccountUsage> {
  if (!status.ready) {
    return baseFromStatus(status, {
      planLabel: 'Não configurado',
      planKind: 'unknown',
      source: 'unavailable',
    });
  }

  const resolved =
    (await resolveBackendExecutable('codex')) ||
    resolveBin(['CODEX_BIN'], 'codex');
  const doctor = await runCliJson(resolved, ['doctor', '--json'], {
    timeoutMs: 15_000,
  });
  const auth = parseCodexDoctorAuth(doctor);

  if (auth.mode === 'chatgpt') {
    return baseFromStatus(status, {
      planLabel: 'ChatGPT',
      planKind: 'chatgpt',
      source: 'live',
      detail:
        'Auth ChatGPT confirmada (`codex doctor`). Cotas 5h/semana só na TUI `/usage` ou em Settings → Usage no ChatGPT — sem endpoint headless.',
      buckets: [],
    });
  }
  if (auth.mode === 'api') {
    return baseFromStatus(status, {
      planLabel: 'API key',
      planKind: 'api',
      source: 'live',
      detail:
        'Auth por API key. Uso é cobrado no billing OpenAI; sem barras de plano ChatGPT.',
      buckets: [],
    });
  }

  return baseFromStatus(status, {
    planLabel: 'Codex CLI',
    planKind: 'unknown',
    source: 'inferred',
    detail:
      'CLI pronto, mas o tipo de conta não veio no doctor. Cotas: `/usage` na TUI ou chatgpt.com.',
    buckets: [],
  });
}

async function usageForCursor(
  status: AgentBackendStatus,
): Promise<ProviderAccountUsage> {
  const { loadCursorAccountUsage } = await import('./cursor-account-usage.js');
  return loadCursorAccountUsage({
    label: status.label,
    ready: status.ready,
    detail: status.detail,
  });
}

export async function listAccountUsage(): Promise<AccountUsageSnapshot> {
  const { backends } = await listAgentBackendStatuses();

  const providers = await Promise.all(
    backends.map(async (status) => {
      if (status.id === 'antigravity') return usageForAntigravity(status);
      if (status.id === 'claude-code') return usageForClaude(status);
      if (status.id === 'codex') return usageForCodex(status);
      if (status.id === 'cursor') return usageForCursor(status);
      return baseFromStatus(status, {});
    }),
  );

  return {
    updatedAt: new Date().toISOString(),
    providers,
  };
}
