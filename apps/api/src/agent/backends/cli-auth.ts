import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentBackendId } from '../backend.js';
import { toSpawnableCli } from './spawnable-cli.js';

const execFileAsync = promisify(execFile);

export type CliAuthProbe = {
  authenticated: boolean;
  detail: string | null;
};

async function runCapture(
  resolved: string,
  args: string[],
  timeoutMs = 10_000,
): Promise<{ text: string; code: number | null }> {
  const spawnable = toSpawnableCli(resolved, args);
  try {
    const { stdout, stderr } = await execFileAsync(
      spawnable.command,
      spawnable.args,
      {
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 2_000_000,
        env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' },
      },
    );
    return { text: `${stdout}\n${stderr}`.trim(), code: 0 };
  } catch (error) {
    const err = error as {
      stdout?: string;
      stderr?: string;
      code?: number | string | null;
    };
    return {
      text: `${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim(),
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

function firstJsonObject(text: string): unknown | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    // Prefer first complete object (tolerates trailing noise).
    const slice = text.slice(start);
    const parsed = JSON.parse(slice) as unknown;
    return parsed;
  } catch {
    const end = text.lastIndexOf('}');
    if (end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
}

export function parseClaudeAuthStatus(text: string): CliAuthProbe {
  const raw = firstJsonObject(text);
  if (!raw || typeof raw !== 'object') {
    return { authenticated: false, detail: 'auth status ilegível' };
  }
  const row = raw as { loggedIn?: boolean; authMethod?: string };
  if (row.loggedIn === true) {
    return {
      authenticated: true,
      detail: row.authMethod ? `login: ${row.authMethod}` : 'autenticado',
    };
  }
  if (row.loggedIn === false) {
    return {
      authenticated: false,
      detail: 'CLI instalado, mas sem login — rode `claude auth login`',
    };
  }
  return { authenticated: false, detail: 'auth status desconhecido' };
}

export function parseCodexAuthProbe(text: string): CliAuthProbe {
  const raw = firstJsonObject(text);
  const checks =
    raw && typeof raw === 'object'
      ? (raw as { checks?: Record<string, unknown> }).checks
      : undefined;
  const auth = checks?.['auth.credentials'] as
    | {
        status?: string;
        summary?: string;
        details?: Record<string, unknown>;
      }
    | undefined;
  const modeRaw = String(
    auth?.details?.['stored auth mode'] ??
      auth?.details?.auth_mode ??
      '',
  ).toLowerCase();
  if (modeRaw.includes('chatgpt') || modeRaw.includes('api')) {
    return {
      authenticated: true,
      detail: auth?.summary || `auth ${modeRaw.includes('chatgpt') ? 'chatgpt' : 'api'}`,
    };
  }
  if (
    auth?.status === 'error' ||
    /not (logged|signed) in|no auth|missing|unauthor/i.test(
      `${auth?.summary ?? ''} ${text}`,
    )
  ) {
    return {
      authenticated: false,
      detail: 'CLI instalado, mas sem login — rode `codex login`',
    };
  }
  return {
    authenticated: false,
    detail: 'CLI instalado, mas login não confirmado — rode `codex login`',
  };
}

/** `agy usage --json` — sem login: "Please sign in…"; com login: status SUCCESS + groups. */
export function parseAgyUsageAuthProbe(text: string): CliAuthProbe {
  const lower = text.toLowerCase();
  if (
    /please sign in|not signed in|sign in to view|launch the cli without arguments to sign in/i.test(
      text,
    )
  ) {
    return {
      authenticated: false,
      detail:
        'CLI instalado, mas sem login — use Fazer login (ou `agy` no terminal)',
    };
  }
  const raw = firstJsonObject(text);
  if (raw && typeof raw === 'object') {
    const row = raw as {
      status?: string;
      command?: { name?: string; data?: { groups?: unknown[] } };
    };
    if (
      String(row.status || '').toUpperCase() === 'SUCCESS' &&
      Array.isArray(row.command?.data?.groups)
    ) {
      return { authenticated: true, detail: 'login: agy usage ok' };
    }
  }
  if (/remaining_fraction|"groups"\s*:/.test(text)) {
    return { authenticated: true, detail: 'login: agy usage ok' };
  }
  if (/unauthor|forbidden|401|403/.test(lower)) {
    return {
      authenticated: false,
      detail:
        'CLI instalado, mas sem login — use Fazer login (ou `agy` no terminal)',
    };
  }
  return {
    authenticated: false,
    detail: 'CLI instalado, mas login não confirmado — use Fazer login',
  };
}

/**
 * Verifica autenticação real do CLI (não só binário no PATH).
 */
export async function probeCliAuthentication(
  id: AgentBackendId,
  resolvedBin: string,
): Promise<CliAuthProbe> {
  if (id === 'claude-code') {
    const { text } = await runCapture(resolvedBin, ['auth', 'status'], 8_000);
    return parseClaudeAuthStatus(text);
  }
  if (id === 'codex') {
    const { text } = await runCapture(
      resolvedBin,
      ['doctor', '--json'],
      12_000,
    );
    return parseCodexAuthProbe(text);
  }
  if (id === 'antigravity') {
    const { text } = await runCapture(resolvedBin, ['usage', '--json'], 12_000);
    return parseAgyUsageAuthProbe(text);
  }
  return { authenticated: true, detail: null };
}
