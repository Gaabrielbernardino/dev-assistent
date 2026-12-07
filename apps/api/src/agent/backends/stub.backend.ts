import type {
  AgentBackend,
  AgentRunInput,
  AgentRunResult,
} from '../backend.js';

type ActiveStub = {
  cancelled: boolean;
};

const active = new Map<string, ActiveStub>();

/**
 * Segundo backend de prova: não chama SDK externo.
 * Útil para validar multi-provider sem Cursor.
 */
export const stubBackend: AgentBackend = {
  id: 'stub',
  label: 'Stub (demo)',
  supportsModels: false,

  async run(orderId, input: AgentRunInput): Promise<AgentRunResult> {
    const handle: ActiveStub = { cancelled: false };
    active.set(orderId, handle);

    const startedAt = new Date().toISOString();
    await input.onProgress?.({
      phase: 'Stub: preparando execução…',
      detail: null,
      toolName: null,
      lastEventAt: startedAt,
      eventCount: 1,
    });

    await sleep(400);
    if (handle.cancelled) {
      active.delete(orderId);
      return {
        ok: false,
        cancelled: true,
        summary: 'Execução stub interrompida pelo usuário.',
      };
    }

    await input.onProgress?.({
      phase: 'Stub: simulando trabalho no repositório…',
      detail: input.localPath,
      toolName: 'stub',
      lastEventAt: new Date().toISOString(),
      eventCount: 2,
    });

    await sleep(600);
    active.delete(orderId);

    if (handle.cancelled) {
      return {
        ok: false,
        cancelled: true,
        summary: 'Execução stub interrompida pelo usuário.',
      };
    }

    const intent = input.intent ?? 'unknown';
    return {
      ok: true,
      summary: [
        `Backend stub concluiu o pedido sem alterar arquivos.`,
        `Projeto: ${input.projectName}`,
        `Intent: ${intent}`,
        `Pedido: ${input.utterance.trim() || '(vazio)'}`,
        `Troque AGENT_PROVIDER=cursor (ou agentProvider do projeto) para execução real.`,
      ].join('\n'),
      followUps: [
        {
          label: 'Rodar de novo no Cursor',
          utterance: input.utterance,
          recommended: true,
        },
      ],
      runId: `stub-${orderId.slice(0, 8)}`,
      agentId: null,
      runUsage: {
        modelId: 'stub',
        usage: null,
        costUsd: 0,
        tasks: [
          {
            label: 'Execução stub',
            status: 'finished',
            modelId: 'stub',
            usage: null,
            costUsd: 0,
          },
        ],
      },
    };
  },

  async cancel(orderId: string): Promise<boolean> {
    const handle = active.get(orderId);
    if (!handle) return false;
    handle.cancelled = true;
    return true;
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
