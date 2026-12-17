import type { Capability } from '../build/build.types.js';
import type {
  AgentBackend,
  AgentBackendId,
  AgentModelSelection,
} from './backend.js';
import { routeCapability } from './capability-routing.js';

/** Só leitura: sub-agents nunca editam. O pai (Order) é o único que edita. */
export const SUB_AGENT_CAPABILITIES = ['research', 'review'] as const;
export type SubAgentCapability = (typeof SUB_AGENT_CAPABILITIES)[number];

/** Máximo de sub-agents por Order (soma de todos os lotes). */
export const MAX_SUB_AGENTS_PER_ORDER = 4;
/** Máximo de sub-agents rodando ao mesmo tempo (global, entre Orders). */
export const MAX_SUB_AGENT_CONCURRENCY = 2;
/** Resumo devolvido ao pai: curto para não inchar o contexto. */
export const SUB_AGENT_SUMMARY_MAX_CHARS = 4000;
/** Tempo máximo de cada sub-agent (o pai fica bloqueado esperando o POST). */
export const SUB_AGENT_TIMEOUT_MS = 8 * 60_000;

export type SubAgentRequest = {
  capability: SubAgentCapability;
  /** O que investigar/revisar. */
  task: string;
  /** Contexto curto opcional passado pelo pai. */
  context?: string | null;
};

export type SubAgentStatus = 'done' | 'failed' | 'cancelled' | 'rejected';

export type SubAgentRejectReason =
  | 'invalid_capability'
  | 'empty_task'
  | 'limit_per_order'
  | 'no_read_only_backend';

export type SubAgentResult = {
  /** Posição do pedido no lote. */
  index: number;
  /** Id da run (`<orderId>:sub:<n>`); null quando rejeitado antes de rodar. */
  subOrderId: string | null;
  capability: string;
  provider: AgentBackendId | null;
  status: SubAgentStatus;
  summary: string;
  /** Tarefa pedida (truncada) — para a mesa mostrar o que cada sub-agent fez. */
  task: string;
  reason?: SubAgentRejectReason;
};

/** Ciclo de vida de um sub-agent, para a mesa acompanhar ao vivo. */
export type SubAgentEvent =
  | {
      type: 'started';
      subOrderId: string;
      capability: SubAgentCapability;
      provider: AgentBackendId;
      task: string;
    }
  | { type: 'finished'; result: SubAgentResult };

export type SubAgentParent = {
  orderId: string;
  projectName: string;
  localPath: string;
  modelSelection?: AgentModelSelection | null;
};

export type SubAgentRunnerDeps = {
  getBackend: (id: AgentBackendId) => AgentBackend;
  readyBackends: () => Promise<readonly AgentBackendId[]>;
  quotaBlocked: () => readonly AgentBackendId[];
  maxPerOrder?: number;
  concurrency?: number;
  timeoutMs?: number;
  /** Notificação best-effort (erros do listener nunca derrubam o sub-agent). */
  onEvent?: (parentOrderId: string, event: SubAgentEvent) => void;
};

const TASK_PREVIEW_MAX_CHARS = 240;

function taskPreview(task: unknown): string {
  return typeof task === 'string'
    ? task.trim().slice(0, TASK_PREVIEW_MAX_CHARS)
    : '';
}

export function isSubAgentCapability(
  value: string,
): value is SubAgentCapability {
  return (SUB_AGENT_CAPABILITIES as readonly string[]).includes(value);
}

export function buildSubAgentPrompt(
  request: SubAgentRequest,
  parentUtterance?: string | null,
): string {
  const role =
    request.capability === 'review'
      ? 'Revise o código/diff indicado e aponte problemas concretos (arquivo e linha quando possível).'
      : 'Investigue o repositório e responda à pergunta com fatos conferidos no disco.';
  const lines = [
    'Você é um sub-agent SOMENTE LEITURA de uma solicitação maior.',
    'NÃO edite, crie nem apague arquivos; NÃO rode git commit/push/merge. Quem edita é o agente principal.',
    role,
    `Tarefa: ${request.task.trim()}`,
  ];
  if (request.context?.trim()) {
    lines.push(`Contexto do agente principal: ${request.context.trim()}`);
  }
  if (parentUtterance?.trim()) {
    lines.push(`Solicitação original do usuário: ${parentUtterance.trim()}`);
  }
  lines.push(
    'Devolva um resumo curto e objetivo (achados, arquivos relevantes, riscos). Sem transcrever arquivos inteiros.',
  );
  return lines.join('\n');
}

/**
 * Executa sub-agents de uma Order: só research/review, só em backends que
 * impõem somente leitura, com teto por Order e concorrência global.
 * Roteamento e cota reaproveitam `routeCapability` (sem pins: nunca pede aceite).
 */
export class SubAgentRunner {
  private readonly perOrderCount = new Map<string, number>();
  private readonly activeByOrder = new Map<
    string,
    Map<string, AgentBackend>
  >();
  /** Incrementa a cada cancelAll; nunca é apagado (forget não deve reabrir lotes). */
  private readonly generations = new Map<string, number>();
  private readonly maxPerOrder: number;
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private running = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly deps: SubAgentRunnerDeps) {
    this.maxPerOrder = deps.maxPerOrder ?? MAX_SUB_AGENTS_PER_ORDER;
    this.concurrency = Math.max(
      1,
      deps.concurrency ?? MAX_SUB_AGENT_CONCURRENCY,
    );
    this.timeoutMs = deps.timeoutMs ?? SUB_AGENT_TIMEOUT_MS;
  }

  private emit(parentOrderId: string, event: SubAgentEvent): void {
    try {
      this.deps.onEvent?.(parentOrderId, event);
    } catch {
      // listener é best-effort
    }
  }

  /** Quantos sub-agents ainda cabem nesta Order. */
  remaining(orderId: string): number {
    return Math.max(0, this.maxPerOrder - (this.perOrderCount.get(orderId) ?? 0));
  }

  /** Libera contadores quando a Order termina. */
  forget(orderId: string): void {
    this.perOrderCount.delete(orderId);
  }

  async runBatch(
    parent: SubAgentParent,
    requests: readonly SubAgentRequest[],
    parentUtterance?: string | null,
  ): Promise<SubAgentResult[]> {
    const generation = this.generationOf(parent.orderId);
    const ready = await this.deps.readyBackends();
    const results: SubAgentResult[] = new Array(requests.length);
    const tasks: Array<Promise<void>> = [];

    requests.forEach((request, index) => {
      const rejected = this.admit(parent.orderId, request);
      if (rejected) {
        results[index] = {
          index,
          subOrderId: null,
          capability: String(request.capability),
          provider: null,
          status: 'rejected',
          summary: rejected.message,
          task: taskPreview(request.task),
          reason: rejected.reason,
        };
        return;
      }

      const decision = routeCapability({
        capability: request.capability as Capability,
        ready: ready.filter((id) => this.isReadOnly(id)),
        quotaBlocked: this.deps.quotaBlocked(),
      });
      if (!decision.provider || !this.isReadOnly(decision.provider)) {
        results[index] = {
          index,
          subOrderId: null,
          capability: request.capability,
          provider: null,
          status: 'rejected',
          summary:
            'Nenhum agente pronto impõe somente leitura; sub-agent não executado.',
          task: taskPreview(request.task),
          reason: 'no_read_only_backend',
        };
        return;
      }

      const n = (this.perOrderCount.get(parent.orderId) ?? 0) + 1;
      this.perOrderCount.set(parent.orderId, n);
      const subOrderId = `${parent.orderId}:sub:${n}`;
      const provider = decision.provider;
      tasks.push(
        this.withSlot(async () => {
          // Cancelada (ou Order encerrada) enquanto esperava vaga: não inicia.
          if (this.generationOf(parent.orderId) !== generation) {
            results[index] = {
              index,
              subOrderId: null,
              capability: request.capability,
              provider,
              status: 'cancelled',
              summary: 'Cancelado antes de iniciar (solicitação encerrada).',
              task: taskPreview(request.task),
            };
            return;
          }
          results[index] = await this.runOne(
            index,
            subOrderId,
            provider,
            parent,
            request,
            parentUtterance,
          );
        }),
      );
    });

    await Promise.all(tasks);
    return results;
  }

  /** Cancela todos os sub-agents em execução da Order pai. */
  async cancelAll(parentOrderId: string): Promise<void> {
    // Invalida lotes em andamento: pedidos ainda na fila não chegam a iniciar.
    this.generations.set(parentOrderId, this.generationOf(parentOrderId) + 1);
    const active = this.activeByOrder.get(parentOrderId);
    if (!active) return;
    await Promise.all(
      [...active.entries()].map(async ([subId, backend]) => {
        try {
          await backend.cancel(subId);
        } catch {
          // best-effort
        }
      }),
    );
  }

  private generationOf(orderId: string): number {
    return this.generations.get(orderId) ?? 0;
  }

  private isReadOnly(id: AgentBackendId): boolean {
    return this.deps.getBackend(id).enforcesReadOnly === true;
  }

  private admit(
    orderId: string,
    request: SubAgentRequest,
  ): { reason: SubAgentRejectReason; message: string } | null {
    if (!isSubAgentCapability(String(request.capability))) {
      return {
        reason: 'invalid_capability',
        message: 'Sub-agents só aceitam research ou review.',
      };
    }
    if (typeof request.task !== 'string' || !request.task.trim()) {
      return { reason: 'empty_task', message: 'Tarefa vazia.' };
    }
    if (this.remaining(orderId) <= 0) {
      return {
        reason: 'limit_per_order',
        message: `Limite de ${this.maxPerOrder} sub-agents por solicitação atingido.`,
      };
    }
    return null;
  }

  private async runOne(
    index: number,
    subOrderId: string,
    provider: AgentBackendId,
    parent: SubAgentParent,
    request: SubAgentRequest,
    parentUtterance?: string | null,
  ): Promise<SubAgentResult> {
    const backend = this.deps.getBackend(provider);
    const active =
      this.activeByOrder.get(parent.orderId) ??
      new Map<string, AgentBackend>();
    active.set(subOrderId, backend);
    this.activeByOrder.set(parent.orderId, active);
    const base = {
      index,
      subOrderId,
      capability: request.capability,
      provider,
      task: taskPreview(request.task),
    };
    this.emit(parent.orderId, {
      type: 'started',
      subOrderId,
      capability: request.capability,
      provider,
      task: base.task,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void backend.cancel(subOrderId).catch(() => undefined);
    }, this.timeoutMs);
    const finish = (result: SubAgentResult): SubAgentResult => {
      this.emit(parent.orderId, { type: 'finished', result });
      return result;
    };
    try {
      const result = await backend.run(subOrderId, {
        utterance: buildSubAgentPrompt(request, parentUtterance),
        intent: request.capability === 'review' ? 'review' : 'question',
        projectName: parent.projectName,
        localPath: parent.localPath,
        modelSelection: parent.modelSelection ?? null,
        readOnly: true,
      });
      const summary = result.summary
        .trim()
        .slice(0, SUB_AGENT_SUMMARY_MAX_CHARS);
      if (timedOut) {
        return finish({
          ...base,
          status: 'failed',
          summary: `Tempo esgotado (${Math.round(this.timeoutMs / 60_000)} min); sub-agent cancelado.`,
        });
      }
      if (result.cancelled) {
        return finish({ ...base, status: 'cancelled', summary });
      }
      return finish({
        ...base,
        status: result.ok ? 'done' : 'failed',
        summary,
      });
    } catch (error) {
      return finish({
        ...base,
        status: 'failed',
        summary: error instanceof Error ? error.message : String(error),
      });
    } finally {
      clearTimeout(timer);
      active.delete(subOrderId);
      if (active.size === 0) this.activeByOrder.delete(parent.orderId);
    }
  }

  private async withSlot(fn: () => Promise<void>): Promise<void> {
    if (this.running >= this.concurrency) {
      // O slot é repassado direto por quem sai (sem janela para estourar o teto).
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      await fn();
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}

/** Formata os resultados para o pai (bloco de texto curto). */
export function formatSubAgentResults(
  results: readonly SubAgentResult[],
): string {
  return results
    .map((r) => {
      const head = `[${r.index + 1}] ${r.capability} — ${r.status}${
        r.provider ? ` (${r.provider})` : ''
      }`;
      return `${head}\n${r.summary}`;
    })
    .join('\n\n');
}
