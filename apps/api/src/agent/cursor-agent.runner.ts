import { access } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import {
  progressFromStreamEvent,
  type AgentProgress,
} from './agent-progress.js';
import {
  resolveModelSelection,
  type ModelSelection,
} from './cursor-models.js';
import {
  extractFollowUps,
  FOLLOWUPS_PROMPT_HINT,
  type AgentFollowUp,
} from './follow-ups.js';
import { RunUsageTracker, type RunUsageSnapshot } from './run-usage.js';
import {
  resolveStallAbortMs,
  shouldAbortForStall,
  stallAbortMessage,
  STALL_CHECK_EVERY_MS,
} from './stall-watchdog.js';
import { formatAttachmentsPromptBlock } from '../orders/order-attachments.js';
import { agentLimitsInstruction } from '../orders/effect-summary.js';
import type { AgentRunAttachment } from './backend.js';

export type CursorRunInput = {
  utterance: string;
  intent: string | null;
  projectName: string;
  localPath: string;
  /** Sessão Cursor anterior neste projeto — follow-up mantém contexto. */
  agentId?: string | null;
  /** Resumos recentes se a sessão não puder ser retomada. */
  priorSummaries?: string[];
  /** Modelo escolhido na mesa (Auto ou ID fixo). */
  modelSelection?: ModelSelection | null;
  attachments?: AgentRunAttachment[];
  /** Atualiza o pedido com o progresso live do stream. */
  onProgress?: (progress: AgentProgress) => void | Promise<void>;
};

export type CursorRunResult = {
  ok: boolean;
  cancelled?: boolean;
  /** Abort automático por silêncio do stream (hang conhecido do SDK em edit). */
  stalled?: boolean;
  summary: string;
  followUps?: AgentFollowUp[];
  runId?: string;
  agentId?: string;
  runUsage?: RunUsageSnapshot | null;
};

type ActiveHandle = {
  cancel: () => Promise<void>;
};

const activeHandles = new Map<string, ActiveHandle>();

/** Não gravar progresso no disco mais que 1× por este intervalo (evita stall do stream). */
const PROGRESS_FLUSH_MS = 1500;
/** Após silêncio pós-ferramenta, avisar que ainda está gerando a resposta. */
const SILENCE_HINT_MS = 45_000;

function buildPrompt(
  input: CursorRunInput,
  opts: { resumed: boolean },
): string {
  const intentHint = input.intent
    ? `Intenção detectada pelo controlador: ${input.intent}.`
    : 'Intenção não classificada; interprete o pedido.';

  const attachmentLines = formatAttachmentsPromptBlock(input.attachments);
  const limits = agentLimitsInstruction(input.intent);
  const limitsLines = limits ? [limits] : [];

  if (opts.resumed) {
    return [
      'Continuação da conversa no Dev Assistant (mesmo projeto).',
      'Mantenha o contexto das mensagens anteriores nesta sessão.',
      intentHint,
      'Execute o pedido do usuário. Não peça confirmação de novo salvo risco grave não previsto.',
      ...limitsLines,
      'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
      FOLLOWUPS_PROMPT_HINT,
      ...attachmentLines,
      '',
      `Pedido do usuário: ${input.utterance}`,
    ].join('\n');
  }

  const prior =
    input.priorSummaries && input.priorSummaries.length > 0
      ? [
          'Contexto de pedidos anteriores neste projeto (a sessão Cursor anterior não pôde ser retomada):',
          ...input.priorSummaries.map((s, i) => `--- Pedido ${i + 1} ---\n${s}`),
          '',
        ]
      : [];

  return [
    `Você é o agente de execução do Dev Assistant no projeto "${input.projectName}".`,
    intentHint,
    'Execute o pedido do usuário neste repositório local.',
    'Respeite confirmações já dadas pelo usuário no controlador; não peça confirmação de novo salvo risco grave não previsto.',
    ...limitsLines,
    'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
    FOLLOWUPS_PROMPT_HINT,
    ...prior,
    ...attachmentLines,
    `Pedido do usuário: ${input.utterance}`,
  ].join('\n');
}

export async function cancelCursorAgent(orderId: string): Promise<boolean> {
  const handle = activeHandles.get(orderId);
  if (!handle) return false;
  await handle.cancel();
  return true;
}

export async function runCursorAgent(
  orderId: string,
  input: CursorRunInput,
): Promise<CursorRunResult> {
  const { resolveProviderApiKey } = await import('./backends/cli-status.js');
  const apiKey = await resolveProviderApiKey('cursor');
  if (!apiKey) {
    return {
      ok: false,
      summary:
        'CURSOR_API_KEY não configurada. Cole a key em Agente → Cursor → Configurar (ou no .env).',
    };
  }

  const cwd = path.resolve(input.localPath);
  try {
    await access(cwd, fsConstants.R_OK);
  } catch {
    return {
      ok: false,
      summary: `Caminho do projeto inacessível: ${cwd}`,
    };
  }

  try {
    const { Agent } = await import('@cursor/sdk');
    const model = await resolveModelSelection({
      preferred: input.modelSelection ?? null,
      apiKey,
    });
    const options = {
      apiKey,
      model,
      local: { cwd },
    };

    let agent = null as Awaited<ReturnType<typeof Agent.create>> | null;
    let resumed = false;

    try {
      if (input.agentId?.trim()) {
        try {
          agent = await Agent.resume(input.agentId.trim(), options);
          resumed = true;
        } catch {
          agent = await Agent.create(options);
          resumed = false;
        }
      } else {
        agent = await Agent.create(options);
      }

      const run = await agent.send(buildPrompt(input, { resumed }));
      const usageTracker = new RunUsageTracker(model.id);
      activeHandles.set(orderId, {
        cancel: async () => {
          await run.cancel();
        },
      });

      let latestProgress: AgentProgress | null = null;
      let lastFlushAt = 0;
      let flushTimer: ReturnType<typeof setTimeout> | null = null;
      let silenceTimer: ReturnType<typeof setTimeout> | null = null;
      let writing = false;
      let pendingWrite: AgentProgress | null = null;
      let lastActivityAt = Date.now();
      let abortedForStall = false;
      const stallAbortMs = resolveStallAbortMs();
      let stallTimer: ReturnType<typeof setInterval> | null = null;

      const writeProgress = (progress: AgentProgress) => {
        if (!input.onProgress) return;
        pendingWrite = {
          ...progress,
          runUsage: usageTracker.snapshot(),
        };
        if (writing) return;
        writing = true;
        void (async () => {
          while (pendingWrite) {
            const snapshot = pendingWrite;
            pendingWrite = null;
            try {
              await input.onProgress?.(snapshot);
            } catch {
              // best-effort
            }
          }
          writing = false;
        })();
      };

      const scheduleFlush = (progress: AgentProgress, force = false) => {
        latestProgress = progress;
        const now = Date.now();
        if (force || now - lastFlushAt >= PROGRESS_FLUSH_MS) {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          lastFlushAt = now;
          writeProgress(progress);
          return;
        }
        if (flushTimer) return;
        const wait = PROGRESS_FLUSH_MS - (now - lastFlushAt);
        flushTimer = setTimeout(() => {
          flushTimer = null;
          if (!latestProgress) return;
          lastFlushAt = Date.now();
          writeProgress(latestProgress);
        }, Math.max(wait, 50));
      };

      const armSilenceHint = () => {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => {
          if (!latestProgress) return;
          const hint: AgentProgress = {
            ...latestProgress,
            phase:
              'Ainda gerando a resposta final (sem novas ferramentas)…',
            detail: latestProgress.detail,
            lastEventAt: new Date().toISOString(),
            eventCount: latestProgress.eventCount + 1,
          };
          latestProgress = hint;
          writeProgress(hint);
        }, SILENCE_HINT_MS);
      };

      const consumeStream = async () => {
        if (typeof run.stream !== 'function') return;
        try {
          for await (const event of run.stream()) {
            lastActivityAt = Date.now();
            usageTracker.ingest(
              event as Parameters<typeof usageTracker.ingest>[0],
            );
            const mapped = progressFromStreamEvent(
              event as Parameters<typeof progressFromStreamEvent>[0],
              latestProgress,
            );
            if (!mapped) {
              if (
                event &&
                typeof event === 'object' &&
                (event as { type?: string }).type === 'thinking'
              ) {
                armSilenceHint();
              }
              continue;
            }
            const type = (event as { type?: string }).type;
            const force =
              type === 'task' ||
              type === 'status' ||
              (type === 'tool_call' &&
                (event as { status?: string }).status === 'running');
            scheduleFlush(mapped, force);
            if (
              type === 'tool_call' &&
              (event as { status?: string }).status === 'completed'
            ) {
              armSilenceHint();
            } else if (type === 'assistant' || type === 'status') {
              if (silenceTimer) {
                clearTimeout(silenceTimer);
                silenceTimer = null;
              }
            }
          }
        } catch {
          // Stream pode falhar sem impedir wait().
        }
      };

      stallTimer = setInterval(() => {
        if (abortedForStall) return;
        if (!shouldAbortForStall(lastActivityAt, Date.now(), stallAbortMs)) {
          return;
        }
        abortedForStall = true;
        const hint: AgentProgress = {
          phase: 'Sem sinais — interrompendo automaticamente…',
          detail: latestProgress?.detail ?? null,
          toolName: latestProgress?.toolName ?? null,
          lastEventAt: new Date().toISOString(),
          eventCount: (latestProgress?.eventCount ?? 0) + 1,
        };
        latestProgress = hint;
        writeProgress(hint);
        void run.cancel().catch(() => undefined);
      }, STALL_CHECK_EVERY_MS);

      const streamDone = consumeStream();
      try {
        const result = await run.wait();
        await streamDone.catch(() => undefined);

        if (latestProgress) writeProgress(latestProgress);

        for (let i = 0; i < 20 && writing; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 25));
        }

        const agentId = agent.agentId;
        let agentUsage: unknown = null;
        try {
          if (typeof agent.getUsage === 'function') {
            agentUsage = await agent.getUsage({ runId: result.id });
          }
        } catch {
          // Conta pode não expor billing.
        }
        const runUsage = usageTracker.finalize(
          {
            model:
              typeof result.model === 'object' && result.model
                ? result.model
                : typeof result.model === 'string'
                  ? { id: result.model }
                  : { id: model.id },
            usage: result.usage,
          },
          agentUsage as Parameters<typeof usageTracker.finalize>[1],
        );

        if (result.status === 'cancelled') {
          if (abortedForStall) {
            return {
              ok: false,
              stalled: true,
              summary: stallAbortMessage(stallAbortMs),
              runId: result.id,
              agentId,
              runUsage,
            };
          }
          return {
            ok: false,
            cancelled: true,
            summary: 'Execução interrompida pelo usuário.',
            runId: result.id,
            agentId,
            runUsage,
          };
        }

        if (result.status === 'error') {
          return {
            ok: false,
            summary: `Agente Cursor falhou (run ${result.id}).`,
            runId: result.id,
            agentId,
            runUsage,
          };
        }

        const text =
          typeof result.result === 'string' && result.result.trim()
            ? result.result.trim()
            : `Agente Cursor finalizou com status ${result.status}.`;
        const { summary, followUps } = extractFollowUps(text);

        return {
          ok: true,
          summary: summary.slice(0, 4000),
          followUps,
          runId: result.id,
          agentId,
          runUsage,
        };
      } finally {
        if (stallTimer) clearInterval(stallTimer);
        if (flushTimer) clearTimeout(flushTimer);
        if (silenceTimer) clearTimeout(silenceTimer);
        activeHandles.delete(orderId);
        agent?.close();
      }
    } catch (innerError) {
      activeHandles.delete(orderId);
      agent?.close();
      throw innerError;
    }
  } catch (error) {
    activeHandles.delete(orderId);
    const message =
      error instanceof Error ? error.message : 'Falha desconhecida no Cursor SDK';
    return {
      ok: false,
      summary: `Não foi possível iniciar o agente Cursor: ${message}`,
    };
  }
}
