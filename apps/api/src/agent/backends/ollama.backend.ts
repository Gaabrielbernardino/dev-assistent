import { type AgentProgress, withAssistantText } from '../agent-progress.js';
import type {
  AgentBackend,
  AgentRunInput,
  AgentRunResult,
} from '../backend.js';
import { extractFollowUps } from '../follow-ups.js';
import {
  ollamaBaseUrl,
  probeOllama,
  resolveOllamaNumCtx,
  streamOllamaChat,
  type OllamaMessage,
} from '../ollama-client.js';
import { ensureOllamaServer } from '../ollama-server.js';
import { ollamaToolDefinitions, runOllamaTool } from '../ollama-tools.js';
import {
  buildAgentHarnessText,
  buildLayeredAgentPrompt,
  type AgentPromptLayers,
} from '../prompt-layers.js';
import { cliModelFlags } from '../provider-models.js';
import { resolveCliMaxRunMs } from '../stall-watchdog.js';
import { cliSkipPermissionsEnabled } from './cli-permissions.js';
import { cancelCliBackend } from './cli-process.js';

/**
 * Modelo local pode levar minutos lendo o prompt antes da 1ª saída
 * (carga na GPU + prompt longo).
 */
const STALL_ABORT_MS = 15 * 60_000;
const MAX_TURNS = 50;
const PROGRESS_EVERY_MS = 750;
/** Estimativa conservadora para não estourar `num_ctx`. */
const CHARS_PER_TOKEN = 3;

const active = new Map<string, AbortController>();

export function buildOllamaMessages(input: AgentRunInput): OllamaMessage[] {
  const layers: AgentPromptLayers = {
    projectName: input.projectName,
    utterance: input.utterance,
    intent: input.intent,
    sessionContextSummary: input.sessionContextSummary,
    priorSummaries: input.priorSummaries,
    attachments: input.attachments,
    commitMessage: input.commitMessage,
    systemExtras: [
      'Você só age por meio das ferramentas disponíveis: chame-as para ler e alterar arquivos, em vez de mostrar o código na resposta.',
      'Nunca apague, limpe nem altere a pasta apps/data/.',
    ],
  };
  const system = [
    buildAgentHarnessText(layers),
    input.projectPolicy?.trim()
      ? `## Política do projeto\n${input.projectPolicy.trim()}`
      : '',
    input.skillsBlock?.trim()
      ? `## Skills (sob demanda)\n${input.skillsBlock.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: buildLayeredAgentPrompt({ ...layers, thinNativeCli: true }).trim(),
    },
  ];
}

/** Descarta saídas antigas de ferramentas antes que o Ollama corte o início. */
export function trimOllamaHistory(
  messages: OllamaMessage[],
  maxChars: number,
): void {
  let total = messages.reduce(
    (sum, message) =>
      sum +
      message.content.length +
      (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0),
    0,
  );
  const omitted = '[saída antiga omitida; chame a ferramenta de novo se precisar]';
  // A última mensagem é a que o modelo acabou de pedir.
  for (const message of messages.slice(0, -1)) {
    if (total <= maxChars) return;
    if (message.role !== 'tool' || message.content.length <= omitted.length) {
      continue;
    }
    total -= message.content.length - omitted.length;
    message.content = omitted;
  }
}

async function runAgentLoop(
  input: AgentRunInput,
  model: string,
  controller: AbortController,
  onActivity: () => void,
): Promise<AgentRunResult> {
  const numCtx = resolveOllamaNumCtx();
  const allowCommands = cliSkipPermissionsEnabled();
  const tools = ollamaToolDefinitions(allowCommands);
  const messages = buildOllamaMessages(input);
  const toolContext = {
    root: input.localPath,
    readablePaths: (input.attachments ?? []).map((item) => item.path),
    allowCommands,
    allowCommit: Boolean(input.commitMessage?.trim()),
    maxOutputChars: Math.floor((numCtx * CHARS_PER_TOKEN) / 6),
    signal: controller.signal,
  };

  let progress: AgentProgress | null = null;
  let eventCount = 0;
  let lastPushAt = 0;
  const push = async (
    phase: string,
    detail: string | null,
    toolName: string | null,
    snapshot?: string,
  ) => {
    lastPushAt = Date.now();
    eventCount += 1;
    progress = withAssistantText(
      {
        phase,
        detail,
        toolName,
        lastEventAt: new Date().toISOString(),
        eventCount,
      },
      progress,
      { snapshot },
    );
    try {
      await input.onProgress?.(progress);
    } catch {
      // best-effort
    }
  };

  const usage = { inputTokens: 0, outputTokens: 0 };

  for (let turn = 1; turn <= MAX_TURNS; turn += 1) {
    trimOllamaHistory(messages, numCtx * CHARS_PER_TOKEN);
    await push(
      turn === 1 ? 'Ollama: carregando o modelo…' : 'Ollama: pensando…',
      model,
      'ollama',
    );

    let streamed = '';
    const reply = await streamOllamaChat({
      model,
      numCtx,
      messages,
      tools,
      signal: controller.signal,
      onChunk: (content) => {
        onActivity();
        streamed += content;
        if (Date.now() - lastPushAt < PROGRESS_EVERY_MS) return;
        void push('Ollama: respondendo…', model, 'ollama', streamed || undefined);
      },
    });
    usage.inputTokens += reply.inputTokens;
    usage.outputTokens += reply.outputTokens;
    messages.push(reply.message);

    const calls = reply.message.tool_calls ?? [];
    if (calls.length === 0) {
      const text = reply.message.content.trim();
      if (!text) {
        return {
          ok: false,
          summary: `O modelo “${model}” terminou sem responder nem usar ferramentas. Tente outro modelo ou um pedido mais específico.`,
        };
      }
      const { summary, followUps } = extractFollowUps(text);
      const modelUsage = {
        ...usage,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: usage.inputTokens + usage.outputTokens,
      };
      return {
        ok: true,
        summary: summary.slice(0, 4000),
        followUps,
        runUsage: {
          modelId: model,
          usage: modelUsage,
          costUsd: null,
          tasks: [
            {
              label: 'Execução Ollama',
              status: 'finished',
              modelId: model,
              usage: modelUsage,
              costUsd: null,
            },
          ],
        },
      };
    }

    for (const call of calls) {
      if (controller.signal.aborted) throw new Error('aborted');
      const name = call.function.name;
      const args = call.function.arguments ?? {};
      const target = args.path ?? args.command ?? args.pattern;
      await push(
        `Ollama: ${name}`,
        typeof target === 'string' ? target.slice(0, 400) : null,
        name,
        reply.message.content || undefined,
      );
      const output = await runOllamaTool(name, args, toolContext);
      onActivity();
      messages.push({ role: 'tool', tool_name: name, content: output });
    }
  }

  return {
    ok: false,
    summary: `Ollama atingiu o limite de ${MAX_TURNS} passos sem concluir. Reenvie com um escopo menor.`,
  };
}

/**
 * Modelos locais do Ollama, executados pelo agente próprio da mesa.
 */
export const ollamaBackend: AgentBackend = {
  id: 'ollama',
  label: 'Ollama',
  supportsModels: true,

  async run(orderId, input) {
    const controller = new AbortController();
    active.set(orderId, controller);
    let stopReason: 'stall' | 'max' | null = null;
    const abortWith = (reason: 'stall' | 'max') => {
      stopReason = reason;
      controller.abort();
    };
    let stallTimer = setTimeout(() => abortWith('stall'), STALL_ABORT_MS);
    const onActivity = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => abortWith('stall'), STALL_ABORT_MS);
    };
    const maxRunMs = resolveCliMaxRunMs();
    const maxTimer =
      maxRunMs > 0 ? setTimeout(() => abortWith('max'), maxRunMs) : null;

    try {
      // O Ollama pode ter sido fechado depois da seleção do modelo.
      await ensureOllamaServer(ollamaBaseUrl());
      const model =
        cliModelFlags(input.modelSelection).model ??
        (await probeOllama()).models[0]?.id;
      if (!model) {
        return {
          ok: false,
          summary:
            'Nenhum modelo local disponível. Confira se o Ollama está instalado e baixe um modelo com suporte a ferramentas (ollama pull <modelo>).',
        };
      }
      const result = await runAgentLoop(input, model, controller, onActivity);
      if (controller.signal.aborted) throw new Error('aborted');
      return { ...result, runId: `ollama-${orderId.slice(0, 8)}`, agentId: null };
    } catch (error) {
      if (stopReason) {
        return {
          ok: false,
          stalled: true,
          summary:
            stopReason === 'stall'
              ? 'Ollama ficou 15 minutos sem responder — execução interrompida.'
              : 'Ollama passou do tempo máximo da solicitação (CLI_MAX_RUN_MS).',
        };
      }
      if (controller.signal.aborted) {
        return {
          ok: false,
          cancelled: true,
          summary: 'Execução Ollama interrompida pelo usuário.',
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        summary: `Falha no Ollama (${ollamaBaseUrl()}): ${message}`,
      };
    } finally {
      clearTimeout(stallTimer);
      if (maxTimer) clearTimeout(maxTimer);
      active.delete(orderId);
    }
  },

  async cancel(orderId) {
    const controller = active.get(orderId);
    controller?.abort();
    const killed = await cancelCliBackend(orderId);
    return killed || Boolean(controller);
  },
};
