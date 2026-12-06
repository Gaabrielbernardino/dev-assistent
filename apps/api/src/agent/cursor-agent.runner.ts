import { access } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';

export type CursorRunInput = {
  utterance: string;
  intent: string | null;
  projectName: string;
  localPath: string;
  /** Sessão Cursor anterior neste projeto — follow-up mantém contexto. */
  agentId?: string | null;
  /** Resumos recentes se a sessão não puder ser retomada. */
  priorSummaries?: string[];
};

export type CursorRunResult = {
  ok: boolean;
  cancelled?: boolean;
  summary: string;
  runId?: string;
  agentId?: string;
};

type ActiveHandle = {
  cancel: () => Promise<void>;
};

const activeHandles = new Map<string, ActiveHandle>();

function buildPrompt(
  input: CursorRunInput,
  opts: { resumed: boolean },
): string {
  const intentHint = input.intent
    ? `Intenção detectada pelo controlador: ${input.intent}.`
    : 'Intenção não classificada; interprete o pedido.';

  if (opts.resumed) {
    return [
      'Continuação da conversa no Dev Assistant (mesmo projeto).',
      'Mantenha o contexto das mensagens anteriores nesta sessão.',
      intentHint,
      'Execute o pedido do usuário. Não peça confirmação de novo salvo risco grave não previsto.',
      'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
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
    'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
    ...prior,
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
  const apiKey = process.env.CURSOR_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      summary:
        'CURSOR_API_KEY não configurada. Defina a chave no .env da API para executar no Cursor.',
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
    const modelId = process.env.CURSOR_MODEL?.trim() || 'composer-2.5';
    const options = {
      apiKey,
      model: { id: modelId },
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
      activeHandles.set(orderId, {
        cancel: async () => {
          await run.cancel();
        },
      });

      const result = await run.wait();
      const agentId = agent.agentId;

      if (result.status === 'cancelled') {
        return {
          ok: false,
          cancelled: true,
          summary: 'Execução interrompida pelo usuário.',
          runId: result.id,
          agentId,
        };
      }

      if (result.status === 'error') {
        return {
          ok: false,
          summary: `Agente Cursor falhou (run ${result.id}).`,
          runId: result.id,
          agentId,
        };
      }

      const text =
        typeof result.result === 'string' && result.result.trim()
          ? result.result.trim()
          : `Agente Cursor finalizou com status ${result.status}.`;

      return {
        ok: true,
        summary: text.slice(0, 4000),
        runId: result.id,
        agentId,
      };
    } finally {
      activeHandles.delete(orderId);
      agent?.close();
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
