import {
  spawn,
  type ChildProcessByStdio,
} from 'node:child_process';
import { existsSync } from 'node:fs';
import type { Readable } from 'node:stream';
import type { AgentProgress } from '../agent-progress.js';
import type { AgentRunInput, AgentRunResult } from '../backend.js';
import { extractFollowUps } from '../follow-ups.js';
import { buildCliSystemExtras, buildSubAgentsHint } from '../harness-profile.js';
import {
  buildAgentHarnessText,
  buildLayeredAgentPrompt,
} from '../prompt-layers.js';
import type { RunTokenUsage } from '../run-usage.js';
import {
  CLI_HEARTBEAT_EVERY_MS,
  CLI_SILENCE_HINT_MS,
  CLI_STALL_CHECK_EVERY_MS,
  DEFAULT_CLI_PERMISSION_STALL_MS,
  DEFAULT_CLI_MAX_RUN_MS,
  cliMaxRunAbortMessage,
  cliPermissionStallMessage,
  cliStallAbortMessage,
  resolveCliMaxRunMs,
  resolveCliStallAbortMs,
  shouldAbortForStall,
} from '../stall-watchdog.js';
import { isCliKeepaliveLine } from './cli-stream-activity.js';
import { looksLikeCliPermissionWait } from './cli-permissions.js';
import {
  FORCE_EXIT_AFTER_KILL_MS,
  killProcessTree,
} from './kill-process-tree.js';
import {
  createUserActionOpener,
  looksLikeInteractiveLogin,
} from './open-user-action.js';
import { envForSpawnable, toSpawnableCli } from './spawnable-cli.js';

export type CliCommand = {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  /** Texto enviado ao stdin (ex.: prompt que não pode passar pelo cmd.exe). */
  stdin?: string;
};

/** Prompt do `-p`/`exec` + harness opcional para `--append-system-prompt`. */
export type CliPromptBundle = {
  prompt: string;
  /** Quando o CLI aceita append (Claude); senão o harness já veio embutido em `prompt`. */
  appendSystemPrompt?: string | null;
};

export type CliBackendConfig = {
  id: string;
  label: string;
  /**
   * Se true, harness vai em `appendSystemPrompt` e o `-p` fica fino
   * (sem System/política/skills — o CLI carrega rules nativas).
   */
  supportsAppendSystemPrompt?: boolean;
  buildCommand: (bundle: CliPromptBundle, input: AgentRunInput) => CliCommand;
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
  /**
   * Timeout de silêncio próprio do backend (ms). Opus High pode pensar
   * vários minutos entre ferramentas sem emitir stdout.
   */
  stallAbortMs?: number;
};

type CliChild = ChildProcessByStdio<
  import('node:stream').Writable,
  Readable,
  Readable
>;

type ActiveCli = {
  child: CliChild;
  cancelled: boolean;
};

const active = new Map<string, ActiveCli>();

function killAllActiveCliChildren(): void {
  for (const [orderId, handle] of active.entries()) {
    handle.cancelled = true;
    killProcessTree(handle.child.pid, 'SIGTERM');
    active.delete(orderId);
  }
}

let processExitHooksRegistered = false;

function registerProcessExitHooks(): void {
  if (processExitHooksRegistered) return;
  processExitHooksRegistered = true;
  const onExit = () => {
    killAllActiveCliChildren();
  };
  process.once('exit', onExit);
  process.once('SIGTERM', onExit);
  process.once('SIGINT', onExit);
}

registerProcessExitHooks();

/**
 * Evita hang de git/editor em spawn sem TTY.
 * Não força CI=1: vários CLIs (codex login) usam CI para NÃO abrir o browser.
 */
function resolveNoopGitEditor(): string {
  if (process.platform !== 'win32') return 'true';
  // Evita `cmd.exe /c exit 0` (flash de console no Windows).
  for (const candidate of [
    'C:\\Program Files\\Git\\usr\\bin\\true.exe',
    'C:\\Program Files (x86)\\Git\\usr\\bin\\true.exe',
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return `"${process.execPath}" -e "process.exit(0)"`;
}

function headlessCliEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const gitEditor = process.env.GIT_EDITOR || resolveNoopGitEditor();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NO_COLOR: '1',
    TERM: process.env.TERM || 'dumb',
    GIT_EDITOR: gitEditor,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: process.env.GCM_INTERACTIVE || 'never',
    EDITOR: process.env.EDITOR || gitEditor,
    VISUAL: process.env.VISUAL || gitEditor,
    ...extra,
  };
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value === undefined) delete env[key];
    }
  }
  if (process.env.AGENT_CLI_FORCE_CI === '1') {
    env.CI = '1';
  }
  return env;
}

function cliSystemExtras(input: AgentRunInput, orderId?: string): string[] {
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
  return buildCliSystemExtras({
    intent: input.intent,
    utterance: input.utterance,
    // Só o agente pai (não read-only) pode acionar sub-agents.
    subAgentsHint:
      orderId && !input.readOnly ? buildSubAgentsHint(orderId, port) : null,
  });
}

/**
 * Prompt fino para CLIs: sem reinject de política/skills/MCP.
 * Com `supportsAppendSystemPrompt`, o harness sai do `-p` e vai no append.
 */
export function buildCliPromptBundle(
  input: AgentRunInput,
  opts?: { supportsAppendSystemPrompt?: boolean; orderId?: string },
): CliPromptBundle {
  const append = Boolean(opts?.supportsAppendSystemPrompt);
  const layers = {
    systemVariant: 'cli' as const,
    projectName: input.projectName,
    utterance: input.utterance,
    intent: input.intent,
    // Defesa em profundidade: CLI nativo não leva estes blocos no `-p`.
    projectPolicy: null as string | null,
    sessionContextSummary: input.sessionContextSummary,
    skillsBlock: null as string | null,
    mcpsBlock: null as string | null,
    priorSummaries: input.priorSummaries,
    attachments: input.attachments,
    commitMessage: input.commitMessage,
    systemExtras: cliSystemExtras(input, opts?.orderId),
    thinNativeCli: append,
  };

  if (append) {
    return {
      prompt: buildLayeredAgentPrompt(layers),
      appendSystemPrompt: buildAgentHarnessText(layers),
    };
  }

  return {
    prompt: buildLayeredAgentPrompt({ ...layers, thinNativeCli: false }),
    appendSystemPrompt: null,
  };
}

/** @deprecated Prefer `buildCliPromptBundle`; mantido para specs legadas. */
export function buildAgentPrompt(input: AgentRunInput): string {
  return buildCliPromptBundle(input).prompt;
}

export async function runCliBackend(
  orderId: string,
  input: AgentRunInput,
  config: CliBackendConfig,
): Promise<AgentRunResult> {
  const bundle = buildCliPromptBundle(input, {
    supportsAppendSystemPrompt: config.supportsAppendSystemPrompt,
    orderId,
  });
  const cmd = config.buildCommand(bundle, input);

  await input.onProgress?.({
    phase: `Iniciando ${config.label}…`,
    detail: cmd.command,
    toolName: null,
    lastEventAt: new Date().toISOString(),
    eventCount: 1,
  });

  const spawnable = toSpawnableCli(cmd.command, cmd.args);

  let child: CliChild;
  try {
    // Nunca shell:true — no Windows o cmd.exe reparseia o prompt
    // multilinha (ex.: "é" vira argumento solto) e os CLIs falham.
    // stdin pipe+end: Codex lê stdin se estiver “piped” e com `ignore`
    // pode ficar ~30s em “Reading additional input from stdin…”.
    child = spawn(spawnable.command, spawnable.args, {
      cwd: input.localPath,
      env: envForSpawnable(spawnable, headlessCliEnv(cmd.env)),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // CLI que sai antes de ler tudo não pode derrubar a API com EPIPE.
    child.stdin.on('error', () => {});
    child.stdin.end(cmd.stdin);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao iniciar o processo';
    return {
      ok: false,
      summary: `Não foi possível iniciar ${config.label} (${spawnable.command}): ${message}. Verifique se o CLI está instalado e no PATH.`,
    };
  }

  registerActiveCli(orderId, child);
  const handle = active.get(orderId)!;

  let latestProgress: AgentProgress | null = null;
  let eventCount = 1;
  let sawOutput = false;
  let conversationId: string | null = null;
  let waitingUserAction = false;
  let waitingPermission = false;
  let abortedForStall = false;
  let abortedForMaxRun = false;
  let lastActivityAt = Date.now();
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const startedAt = Date.now();
  const userActions = createUserActionOpener();
  const stallAbortMs =
    typeof config.stallAbortMs === 'number' && config.stallAbortMs >= 0
      ? config.stallAbortMs
      : resolveCliStallAbortMs();
  const maxRunMs = resolveCliMaxRunMs();
  let settleExit: ((code: number | null) => void) | null = null;
  let forceExitTimer: ReturnType<typeof setTimeout> | null = null;

  const pushProgress = async (progress: AgentProgress) => {
    latestProgress = progress;
    try {
      await input.onProgress?.(progress);
    } catch {
      // best-effort
    }
  };

  const markActivity = () => {
    lastActivityAt = Date.now();
  };

  const killChild = (signal: NodeJS.Signals = 'SIGTERM') => {
    killProcessTree(child.pid, signal);
  };

  /** Se o kill não emitir `close` (árvore Windows / zombie), força o fim do await. */
  const scheduleForceExit = () => {
    if (forceExitTimer) return;
    forceExitTimer = setTimeout(() => {
      killChild('SIGKILL');
      settleExit?.(1);
    }, FORCE_EXIT_AFTER_KILL_MS);
  };

  const noteOpenedUrls = async (urls: string[]) => {
    if (urls.length === 0) return;
    waitingUserAction = true;
    markActivity();
    eventCount += 1;
    await pushProgress({
      phase: 'Ação do usuário: navegador aberto',
      detail: urls[0],
      toolName: 'user-action',
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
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

  // Heartbeat contínuo: status real mesmo após a 1ª saída (evita “parece travado”).
  const heartbeatTimer = setInterval(() => {
    if (handle.cancelled || abortedForStall || abortedForMaxRun) return;
    if (waitingUserAction) return;
    const silentMs = Date.now() - lastActivityAt;
    if (silentMs < CLI_SILENCE_HINT_MS && sawOutput) return;

    const waited = Math.round(
      (sawOutput ? silentMs : Date.now() - startedAt) / 1000,
    );
    eventCount += 1;
    const phase = waitingPermission
      ? `${config.label}: CLI pediu aprovação interativa (sem TTY)`
      : sawOutput
        ? `${config.label}: modelo raciocinando…`
        : `${config.label} em execução…`;
    const detail = waitingPermission
      ? 'Sem prompt na mesa — a execução será interrompida automaticamente'
      : sawOutput
        ? `último arquivo/ferramenta há ${waited}s · Opus/High pode demorar entre passos`
        : `ainda sem saída · ${waited}s (modelo / indexação)`;
    void pushProgress({
      phase,
      detail,
      // Não sobrescreve a última ferramenta/arquivo com o id do backend.
      toolName: latestProgress?.toolName ?? config.id,
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
  }, CLI_HEARTBEAT_EVERY_MS);

  const stallTimer = setInterval(() => {
    if (
      handle.cancelled ||
      abortedForStall ||
      abortedForMaxRun ||
      waitingUserAction
    ) {
      return;
    }

    if (
      maxRunMs > 0 &&
      shouldAbortForStall(startedAt, Date.now(), maxRunMs)
    ) {
      abortedForMaxRun = true;
      handle.cancelled = true;
      eventCount += 1;
      void pushProgress({
        phase: `${config.label}: tempo máximo — interrompendo…`,
        detail: latestProgress?.detail ?? null,
        toolName: config.id,
        lastEventAt: new Date().toISOString(),
        eventCount,
      });
      killChild();
      scheduleForceExit();
      return;
    }

    const limit = waitingPermission
      ? Math.min(
          stallAbortMs || DEFAULT_CLI_PERMISSION_STALL_MS,
          DEFAULT_CLI_PERMISSION_STALL_MS,
        )
      : stallAbortMs;
    if (!shouldAbortForStall(lastActivityAt, Date.now(), limit)) return;

    abortedForStall = true;
    handle.cancelled = true;
    eventCount += 1;
    void pushProgress({
      phase: waitingPermission
        ? `${config.label}: interrompido — CLI pediu OK sem TTY`
        : `${config.label}: sem sinais — interrompendo…`,
      detail: latestProgress?.detail ?? null,
      toolName: config.id,
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
    killChild();
    scheduleForceExit();
  }, CLI_STALL_CHECK_EVERY_MS);

  const taskLogPoller = setInterval(() => {
    if (handle.cancelled || !conversationId) return;
    if (!waitingUserAction && config.id !== 'antigravity') return;
    void userActions.pollAgyTaskLogs(conversationId).then((urls) => {
      if (urls.length > 0) void noteOpenedUrls(urls);
    });
  }, 2_000);

  // Parar na UI: se a árvore não morrer, o await de `close` não pode ficar eterno.
  const cancelWatch = setInterval(() => {
    if (!handle.cancelled) return;
    scheduleForceExit();
  }, CLI_STALL_CHECK_EVERY_MS);

  const onLine = async (stream: 'stdout' | 'stderr', line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    sawOutput = true;
    // Keepalives (rate_limit / system hooks) não renovam o stall.
    if (!isCliKeepaliveLine(stream, trimmed)) {
      markActivity();
    }
    eventCount += 1;

    const convMatch = trimmed.match(
      /"conversation_id"\s*:\s*"([0-9a-f-]{16,})"/i,
    );
    if (convMatch?.[1]) conversationId = convMatch[1];

    const opened = userActions.openFromText(trimmed);
    if (opened.length > 0) {
      await noteOpenedUrls(opened);
    }

    if (
      (/background task/i.test(trimmed) && /https?:\/\//i.test(trimmed)) ||
      looksLikeInteractiveLogin(trimmed)
    ) {
      waitingUserAction = true;
      if (conversationId) {
        const fromLog = await userActions.pollAgyTaskLogs(conversationId);
        if (fromLog.length > 0) await noteOpenedUrls(fromLog);
      }
    }

    // Só texto humano (stderr/aviso). JSON de stream NÃO conta — evita falso
    // “aguardando você” sem botão de aprovar na mesa.
    if (looksLikeCliPermissionWait(trimmed)) {
      waitingPermission = true;
      await pushProgress({
        phase: `${config.label}: CLI pediu aprovação interativa (sem TTY)`,
        detail: trimmed.slice(0, 400),
        toolName: config.id,
        lastEventAt: new Date().toISOString(),
        eventCount,
      });
      return;
    }

    if (config.mapProgressLine) {
      const mapped = config.mapProgressLine(stream, trimmed, latestProgress);
      if (mapped) {
        const commandHint = mapped.detail || '';
        if (looksLikeInteractiveLogin(commandHint)) {
          waitingUserAction = true;
        }
        // Progresso real de ferramenta/resposta cancela falso positivo sticky.
        if (
          mapped.toolName &&
          mapped.toolName !== 'user-action' &&
          mapped.toolName !== 'background'
        ) {
          waitingPermission = false;
        }
        await pushProgress({
          ...mapped,
          eventCount,
          phase:
            waitingUserAction && /background|aguardando/i.test(mapped.phase)
              ? mapped.phase.includes('navegador')
                ? mapped.phase
                : `${mapped.phase} — conclua no navegador`
              : mapped.phase,
        });
        return;
      }
      // Mapper presente mas ignorou a linha: não despejar JSON bruto na UI.
      if (trimmed.startsWith('{')) {
        await pushProgress({
          phase: latestProgress?.phase ?? `${config.label} em execução…`,
          detail: latestProgress?.detail ?? null,
          toolName: latestProgress?.toolName ?? config.id,
          lastEventAt: new Date().toISOString(),
          eventCount,
        });
        return;
      }
    }

    // Evita spam de JSON bruto no painel (agy --output-format json).
    const detail =
      trimmed.startsWith('{') && trimmed.includes('"usage"')
        ? 'resposta JSON recebida'
        : trimmed.startsWith('{')
          ? latestProgress?.detail ?? 'processando…'
          : trimmed.slice(0, 400);

    await pushProgress({
      phase:
        stream === 'stderr'
          ? `${config.label}: ${trimmed.slice(0, 160)}`
          : latestProgress?.phase ?? `${config.label} em execução…`,
      detail,
      toolName: latestProgress?.toolName ?? config.id,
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
      sink.push(chunk);
      buffer += chunk;
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        void onLine(stream, line);
      }
      if (buffer.trim() && parts.length === 0) {
        const peek = buffer.trim();
        if (!isCliKeepaliveLine(stream, peek)) {
          markActivity();
        }
        eventCount += 1;
        void pushProgress({
          phase: `${config.label} em execução…`,
          detail:
            peek.startsWith('{') && peek.length > 80
              ? 'recebendo JSON…'
              : peek.slice(0, 400),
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
    let settled = false;
    settleExit = (code) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    child.on('error', async (error) => {
      await pushProgress({
        phase: `${config.label} falhou ao iniciar`,
        detail: error.message,
        toolName: config.id,
        lastEventAt: new Date().toISOString(),
        eventCount: eventCount + 1,
      });
      settleExit?.(1);
    });
    child.on('close', (code) => settleExit?.(code));
  });

  clearInterval(heartbeatTimer);
  clearInterval(stallTimer);
  clearInterval(taskLogPoller);
  clearInterval(cancelWatch);
  if (forceExitTimer) clearTimeout(forceExitTimer);
  const cancelled = unregisterActiveCli(orderId);

  // Última chance: URL só no resumo final.
  userActions.openFromText(stdoutChunks.join('') + '\n' + stderrChunks.join(''));

  if (abortedForMaxRun) {
    return {
      ok: false,
      stalled: true,
      summary: cliMaxRunAbortMessage(
        maxRunMs || DEFAULT_CLI_MAX_RUN_MS,
        config.label,
      ),
    };
  }

  if (abortedForStall) {
    return {
      ok: false,
      stalled: true,
      summary: waitingPermission
        ? cliPermissionStallMessage(config.label)
        : cliStallAbortMessage(stallAbortMs || DEFAULT_CLI_PERMISSION_STALL_MS, config.label),
    };
  }

  if (cancelled || handle.cancelled) {
    return {
      ok: false,
      cancelled: true,
      summary: `Execução ${config.label} interrompida pelo usuário.`,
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

export function registerActiveCli(
  orderId: string,
  child: CliChild,
): void {
  active.set(orderId, { child, cancelled: false });
}

export function unregisterActiveCli(orderId: string): boolean {
  const handle = active.get(orderId);
  active.delete(orderId);
  return Boolean(handle?.cancelled);
}

export async function cancelCliBackend(orderId: string): Promise<boolean> {
  const handle = active.get(orderId);
  if (!handle) return false;
  handle.cancelled = true;
  killProcessTree(handle.child.pid, 'SIGTERM');
  // Escala para force se o CLI (e Bash filho) não morrerem.
  const pid = handle.child.pid;
  setTimeout(() => {
    const still = active.get(orderId);
    if (!still || still.child !== handle.child) return;
    killProcessTree(pid, 'SIGKILL');
  }, FORCE_EXIT_AFTER_KILL_MS);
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
