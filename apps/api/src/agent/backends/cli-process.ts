import {
  spawn,
  type ChildProcessByStdio,
} from 'node:child_process';
import type { Readable } from 'node:stream';
import type { AgentProgress } from '../agent-progress.js';
import type { AgentRunInput, AgentRunResult } from '../backend.js';
import { formatAttachmentsPromptBlock } from '../../orders/order-attachments.js';
import {
  extractFollowUps,
  FOLLOWUPS_PROMPT_HINT,
} from '../follow-ups.js';
import type { RunTokenUsage } from '../run-usage.js';
import {
  createUserActionOpener,
  looksLikeInteractiveLogin,
} from './open-user-action.js';
import { toSpawnableCli } from './spawnable-cli.js';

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
const HEARTBEAT_EVERY_MS = 8_000;

/**
 * Evita hang de git/editor em spawn sem TTY.
 * Não força CI=1: vários CLIs (codex login) usam CI para NÃO abrir o browser.
 */
function headlessCliEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const gitEditor =
    process.platform === 'win32' ? 'cmd.exe /c exit 0' : 'true';
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NO_COLOR: '1',
    TERM: process.env.TERM || 'dumb',
    GIT_EDITOR: process.env.GIT_EDITOR || gitEditor,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: process.env.GCM_INTERACTIVE || 'never',
    EDITOR: process.env.EDITOR || gitEditor,
    VISUAL: process.env.VISUAL || gitEditor,
    ...extra,
  };
  if (process.env.AGENT_CLI_FORCE_CI === '1') {
    env.CI = '1';
  }
  return env;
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
    'Se o pedido for login/OAuth (codex login, claude auth, etc.): execute o comando, imprima a URL de autorização assim que existir (texto puro, sem esperar o usuário terminar), e deixe o processo em background até o login concluir. A mesa abre o navegador automaticamente.',
    'Nunca apague, limpe nem altere a pasta apps/data/ (projetos, sessão, pedidos).',
    'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
    FOLLOWUPS_PROMPT_HINT,
    ...prior,
    ...formatAttachmentsPromptBlock(input.attachments),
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

  const spawnable = toSpawnableCli(cmd.command, cmd.args);

  let child: CliChild;
  try {
    // Nunca shell:true — no Windows o cmd.exe reparseia o prompt
    // multilinha (ex.: "é" vira argumento solto) e os CLIs falham.
    // stdin pipe+end: Codex lê stdin se estiver “piped” e com `ignore`
    // pode ficar ~30s em “Reading additional input from stdin…”.
    child = spawn(spawnable.command, spawnable.args, {
      cwd: input.localPath,
      env: headlessCliEnv(cmd.env),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.end();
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
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const startedAt = Date.now();
  const userActions = createUserActionOpener();

  const pushProgress = async (progress: AgentProgress) => {
    latestProgress = progress;
    try {
      await input.onProgress?.(progress);
    } catch {
      // best-effort
    }
  };

  const noteOpenedUrls = async (urls: string[]) => {
    if (urls.length === 0) return;
    waitingUserAction = true;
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

  // Só UI: CLIs em json (agy) podem ficar mudos até o fim — não abortar por silêncio.
  const heartbeatTimer = setInterval(() => {
    if (handle.cancelled || sawOutput) return;
    const waited = Math.round((Date.now() - startedAt) / 1000);
    eventCount += 1;
    void pushProgress({
      phase: `${config.label} em execução…`,
      detail: `ainda sem saída · ${waited}s (modelo / indexação)`,
      toolName: config.id,
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
  }, HEARTBEAT_EVERY_MS);

  const taskLogPoller = setInterval(() => {
    if (handle.cancelled || !conversationId) return;
    if (!waitingUserAction && config.id !== 'antigravity') return;
    void userActions.pollAgyTaskLogs(conversationId).then((urls) => {
      if (urls.length > 0) void noteOpenedUrls(urls);
    });
  }, 2_000);

  const onLine = async (stream: 'stdout' | 'stderr', line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    sawOutput = true;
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
      /background task/i.test(trimmed) ||
      looksLikeInteractiveLogin(trimmed)
    ) {
      waitingUserAction = true;
      if (conversationId) {
        const fromLog = await userActions.pollAgyTaskLogs(conversationId);
        if (fromLog.length > 0) await noteOpenedUrls(fromLog);
      }
    }

    if (config.mapProgressLine) {
      const mapped = config.mapProgressLine(stream, trimmed, latestProgress);
      if (mapped) {
        const commandHint = mapped.detail || '';
        if (looksLikeInteractiveLogin(commandHint)) {
          waitingUserAction = true;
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
    }

    // Evita spam de JSON bruto no painel (agy --output-format json).
    const detail =
      trimmed.startsWith('{') && trimmed.includes('"usage"')
        ? 'resposta JSON recebida'
        : trimmed.slice(0, 400);

    await pushProgress({
      phase:
        stream === 'stderr'
          ? `${config.label}: ${trimmed.slice(0, 160)}`
          : `${config.label} em execução…`,
      detail,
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
      sink.push(chunk);
      buffer += chunk;
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        void onLine(stream, line);
      }
      if (buffer.trim() && parts.length === 0) {
        const peek = buffer.trim();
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

  clearInterval(heartbeatTimer);
  clearInterval(taskLogPoller);
  const cancelled = unregisterActiveCli(orderId);

  // Última chance: URL só no resumo final.
  userActions.openFromText(stdoutChunks.join('') + '\n' + stderrChunks.join(''));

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
