import {
  spawn,
  type ChildProcessByStdio,
} from 'node:child_process';
import type { Readable } from 'node:stream';
import type { AgentProgress } from '../agent-progress.js';
import type { AgentRunInput, AgentRunResult } from '../backend.js';
import {
  extractFollowUps,
  FOLLOWUPS_PROMPT_HINT,
} from '../follow-ups.js';
import type { RunTokenUsage } from '../run-usage.js';
import {
  resolveStallAbortMs,
  shouldAbortForStall,
  STALL_CHECK_EVERY_MS,
} from '../stall-watchdog.js';

export type CliCommand = {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
};

export type CliBackendConfig = {
  id: string;
  label: string;
  buildCommand: (prompt: string, input: AgentRunInput) => CliCommand;
  /** Interpreta uma linha de stdout/stderr para progresso (opcional). */
  mapProgressLine?: (
    stream: 'stdout' | 'stderr',
    line: string,
    previous: AgentProgress | null,
  ) => AgentProgress | null;
  /** Extrai o resumo final a partir do stdout/stderr bruto. */
  extractSummary?: (stdout: string, stderr: string) => string | null;
  /** Tokens/usage quando o CLI expõe (ex.: agy --output-format json). */
  extractUsage?: (stdout: string, stderr: string) => RunTokenUsage | null;
};

type CliChild = ChildProcessByStdio<null, Readable, Readable>;

type ActiveCli = {
  child: CliChild;
  cancelled: boolean;
  stalled: boolean;
  /** Última saída real do processo (não heartbeat de UI). */
  lastActivityAt: number;
};

const active = new Map<string, ActiveCli>();
const HEARTBEAT_EVERY_MS = 8_000;

/** Evita hang clássico de git/editor/credencial em spawn sem TTY. */
function headlessCliEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const gitEditor =
    process.platform === 'win32' ? 'cmd.exe /c exit 0' : 'true';
  return {
    ...process.env,
    CI: process.env.CI || '1',
    NO_COLOR: '1',
    TERM: process.env.TERM || 'dumb',
    GIT_EDITOR: process.env.GIT_EDITOR || gitEditor,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: process.env.GCM_INTERACTIVE || 'never',
    EDITOR: process.env.EDITOR || gitEditor,
    VISUAL: process.env.VISUAL || gitEditor,
    ...extra,
  };
}

export function buildAgentPrompt(input: AgentRunInput): string {
  const intentHint = input.intent
    ? `Intenção detectada: ${input.intent}.`
    : 'Intenção não classificada; interprete o pedido.';

  const prior =
    input.priorSummaries && input.priorSummaries.length > 0
      ? [
          '',
          'Contexto de pedidos anteriores nesta sessão:',
          ...input.priorSummaries.map((s, i) => `--- Pedido ${i + 1} ---\n${s}`),
        ]
      : [];

  return [
    `Você é o agente de execução do Dev Assistant no projeto "${input.projectName}".`,
    intentHint,
    'Execute o pedido do usuário neste repositório local.',
    'Ambiente headless: não abra editor interativo; em git commit use sempre -m "mensagem".',
    'Nunca apague, limpe nem altere a pasta apps/data/ (projetos, sessão, pedidos).',
    'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
    FOLLOWUPS_PROMPT_HINT,
    ...prior,
    '',
    `Pedido do usuário: ${input.utterance}`,
  ].join('\n');
}

export async function runCliBackend(
  orderId: string,
  input: AgentRunInput,
  config: CliBackendConfig,
): Promise<AgentRunResult> {
  const prompt = buildAgentPrompt(input);
  const cmd = config.buildCommand(prompt, input);

  await input.onProgress?.({
    phase: `Iniciando ${config.label}…`,
    detail: cmd.command,
    toolName: null,
    lastEventAt: new Date().toISOString(),
    eventCount: 1,
  });

  let child: CliChild;
  try {
    // Nunca shell:true — no Windows o cmd.exe reparseia o prompt
    // multilinha (ex.: "é" vira argumento solto) e os CLIs falham.
    // stdin ignore: alguns CLIs esperam EOF em stdin mesmo com -p.
    child = spawn(cmd.command, cmd.args, {
      cwd: input.localPath,
      env: headlessCliEnv(cmd.env),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao iniciar o processo';
    return {
      ok: false,
      summary: `Não foi possível iniciar ${config.label} (${cmd.command}): ${message}. Verifique se o CLI está instalado e no PATH.`,
    };
  }

  const handle: ActiveCli = {
    child,
    cancelled: false,
    stalled: false,
    lastActivityAt: Date.now(),
  };
  active.set(orderId, handle);

  let latestProgress: AgentProgress | null = null;
  let eventCount = 1;
  let sawOutput = false;
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const startedAt = Date.now();
  const stallAbortMs = resolveStallAbortMs(
    process.env.AGENT_CLI_STALL_ABORT_MS ?? process.env.CURSOR_STALL_ABORT_MS,
  );

  const pushProgress = async (
    progress: AgentProgress,
    options?: { touchActivity?: boolean },
  ) => {
    latestProgress = progress;
    if (options?.touchActivity !== false) {
      handle.lastActivityAt = Date.now();
    }
    try {
      await input.onProgress?.(progress);
    } catch {
      // best-effort
    }
  };

  eventCount += 1;
  await pushProgress({
    phase: `${config.label} em execução…`,
    detail: child.pid
      ? `pid ${child.pid} · aguardando primeira saída`
      : 'aguardando primeira saída',
    toolName: config.id,
    lastEventAt: new Date().toISOString(),
    eventCount,
  });

  const heartbeatTimer = setInterval(() => {
    if (handle.cancelled || handle.stalled || sawOutput) return;
    const waited = Math.round((Date.now() - startedAt) / 1000);
    eventCount += 1;
    void pushProgress(
      {
        phase: `${config.label} em execução…`,
        detail: `ainda sem saída · ${waited}s (modelo / indexação)`,
        toolName: config.id,
        lastEventAt: new Date().toISOString(),
        eventCount,
      },
      { touchActivity: false },
    );
  }, HEARTBEAT_EVERY_MS);

  const stallTimer = setInterval(() => {
    if (handle.cancelled || handle.stalled) return;
    if (
      !shouldAbortForStall(handle.lastActivityAt, Date.now(), stallAbortMs)
    ) {
      return;
    }
    handle.stalled = true;
    void pushProgress({
      phase: 'Sem sinais — interrompendo automaticamente…',
      detail: `${config.label} sem saída por ~${Math.round(stallAbortMs / 1000)}s`,
      toolName: config.id,
      lastEventAt: new Date().toISOString(),
      eventCount: eventCount + 1,
    });
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }, STALL_CHECK_EVERY_MS);

  const onLine = async (stream: 'stdout' | 'stderr', line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    sawOutput = true;
    eventCount += 1;

    if (config.mapProgressLine) {
      const mapped = config.mapProgressLine(stream, trimmed, latestProgress);
      if (mapped) {
        await pushProgress({ ...mapped, eventCount });
        return;
      }
    }

    await pushProgress({
      phase:
        stream === 'stderr'
          ? `${config.label}: ${trimmed.slice(0, 160)}`
          : `${config.label} em execução…`,
      detail: trimmed.slice(0, 400),
      toolName: config.id,
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
  };

  const attachReader = (
    stream: 'stdout' | 'stderr',
    readable: NodeJS.ReadableStream,
    sink: string[],
  ) => {
    let buffer = '';
    readable.setEncoding('utf8');
    readable.on('data', (chunk: string) => {
      sawOutput = true;
      handle.lastActivityAt = Date.now();
      sink.push(chunk);
      buffer += chunk;
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        void onLine(stream, line);
      }
      // Sem newline ainda: mostra que há bytes chegando (evita “travado na init”).
      if (buffer.trim() && parts.length === 0) {
        eventCount += 1;
        void pushProgress({
          phase: `${config.label} em execução…`,
          detail: buffer.trim().slice(0, 400),
          toolName: config.id,
          lastEventAt: new Date().toISOString(),
          eventCount,
        });
      }
    });
    readable.on('end', () => {
      if (buffer.trim()) void onLine(stream, buffer);
    });
  };

  attachReader('stdout', child.stdout, stdoutChunks);
  attachReader('stderr', child.stderr, stderrChunks);

  const exitCode = await new Promise<number | null>((resolve) => {
    child.on('error', async (error) => {
      await pushProgress({
        phase: `${config.label} falhou ao iniciar`,
        detail: error.message,
        toolName: config.id,
        lastEventAt: new Date().toISOString(),
        eventCount: eventCount + 1,
      });
      resolve(1);
    });
    child.on('close', (code) => resolve(code));
  });

  clearInterval(stallTimer);
  clearInterval(heartbeatTimer);
  active.delete(orderId);

  if (handle.cancelled) {
    return {
      ok: false,
      cancelled: true,
      summary: `Execução ${config.label} interrompida pelo usuário.`,
    };
  }

  if (handle.stalled) {
    const seconds = Math.round(stallAbortMs / 1000);
    return {
      ok: false,
      stalled: true,
      summary:
        `${config.label} sem sinais por ${seconds}s — execução interrompida. ` +
        `Em headless isso costuma ser espera de permissão, editor git ou rede. ` +
        `Confira --mode (accept-edits), skip de permissões e se o CLI responde no terminal.`,
    };
  }

  const stdout = stdoutChunks.join('').trim();
  const stderr = stderrChunks.join('').trim();
  const extracted = config.extractSummary?.(stdout, stderr)?.trim() || null;
  const rawSummary =
    extracted ||
    stdout ||
    stderr.slice(-2000) ||
    `${config.label} finalizou sem saída (código ${exitCode ?? 'null'}).`;
  const { summary, followUps } = extractFollowUps(rawSummary);
  const usage = config.extractUsage?.(stdout, stderr) ?? null;
  const modelId = input.modelSelection?.id ?? config.id;
  const effort = input.modelSelection?.params?.find(
    (param) => param.id === 'effort',
  )?.value;
  const modelLabel =
    modelId && effort ? `${modelId} · ${effort}` : modelId;

  if (exitCode !== 0) {
    return {
      ok: false,
      summary: [
        `${config.label} saiu com código ${exitCode ?? 'null'}.`,
        summary.slice(0, 3500),
      ].join('\n'),
      runId: `${config.id}-${orderId.slice(0, 8)}`,
      agentId: null,
      runUsage: usage
        ? {
            modelId: modelLabel,
            usage,
            costUsd: null,
            tasks: [
              {
                label: `Execução ${config.label}`,
                status: 'failed',
                modelId: modelLabel,
                usage,
                costUsd: null,
              },
            ],
          }
        : undefined,
    };
  }

  return {
    ok: true,
    summary: summary.slice(0, 4000),
    followUps,
    runId: `${config.id}-${orderId.slice(0, 8)}`,
    agentId: null,
    runUsage: {
      modelId: modelLabel,
      usage,
      costUsd: null,
      tasks: [
        {
          label: `Execução ${config.label}`,
          status: 'finished',
          modelId: modelLabel,
          usage,
          costUsd: null,
        },
      ],
    },
  };
}

export async function cancelCliBackend(orderId: string): Promise<boolean> {
  const handle = active.get(orderId);
  if (!handle) return false;
  handle.cancelled = true;
  try {
    handle.child.kill('SIGTERM');
  } catch {
    // ignore
  }
  return true;
}

export function resolveBin(
  envKeys: string[],
  fallback: string,
): string {
  for (const key of envKeys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return fallback;
}
