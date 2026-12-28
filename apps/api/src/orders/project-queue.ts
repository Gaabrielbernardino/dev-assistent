import type { Order } from './order.types.js';

/** Solicitação aceita que espera a pasta do projeto ficar livre. */
export function isQueuedOrder(order: Order): boolean {
  return order.status === 'accepted_stub' && Boolean(order.queuedAt);
}

/** Ordem de chegada; empate resolvido pela criação. */
export function sortQueue(orders: Order[]): Order[] {
  return orders
    .filter(isQueuedOrder)
    .sort(
      (a, b) =>
        (a.queuedAt ?? '').localeCompare(b.queuedAt ?? '') ||
        a.createdAt.localeCompare(b.createdAt),
    );
}

/** A execução pode ter deixado arquivos alterados no projeto? */
export function leftChanges(order: Order): boolean {
  if (!order.executionStartedAt) return false;
  if (order.status === 'undone' || order.changesReverted) return false;
  // Sem snapshot inicial o agente nem chegou a rodar (falhou ao preparar).
  if (!order.changesBaseTree) return false;
  // Sem o final não dá para provar que nada mudou: assume que sim.
  if (!order.changesResultTree) return true;
  return order.changesBaseTree !== order.changesResultTree;
}

/**
 * A solicitação e as tentativas anteriores (retry/failover) que ela continua,
 * da mais nova para a mais antiga. Para no ponto em que outra solicitação mexeu
 * no projeto no meio: herdar o snapshot de antes dela faria o diff mostrar — e o
 * desfazer apagar — trabalho alheio.
 */
export function contiguousChain(orders: Order[], order: Order): Order[] {
  const byId = new Map(orders.map((item) => [item.id, item]));
  const ancestry: Order[] = [];
  const seen = new Set([order.id]);
  let parentId = order.retriedFromOrderId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    ancestry.push(parent);
    parentId = parent.retriedFromOrderId;
  }

  const chain = [order];
  for (const parent of ancestry) {
    const from = parent.executionStartedAt;
    const until = chain[chain.length - 1]!.executionStartedAt;
    const interrupted =
      Boolean(from) &&
      orders.some(
        (item) =>
          !seen.has(item.id) &&
          leftChanges(item) &&
          item.executionStartedAt! > from! &&
          (!until || item.executionStartedAt! < until),
      );
    if (interrupted) break;
    chain.push(parent);
  }
  return chain;
}

/**
 * Primeira solicitação de fora da cadeia que mexeu no projeto depois do snapshot
 * de `order`. Se existir, restaurar esse snapshot apagaria o trabalho dela.
 */
export function laterForeignChange(
  orders: Order[],
  order: Order,
): Order | null {
  const chain = contiguousChain(orders, order);
  const ids = new Set(chain.map((item) => item.id));
  const since = chain
    .map((item) => item.executionStartedAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  if (!since) return null;
  return (
    orders.find(
      (item) =>
        !ids.has(item.id) &&
        leftChanges(item) &&
        item.executionStartedAt! > since,
    ) ?? null
  );
}

/**
 * Diff amplo esperando “manter ou desfazer”. Enquanto o usuário não decide,
 * ninguém mais escreve no projeto — senão recusar desfaria o trabalho seguinte.
 */
export function pendingDiffDecision(orders: Order[]): Order | null {
  return (
    orders.find(
      (item) =>
        item.status === 'needs_confirmation' &&
        item.interpretationErrorCode === 'high_impact_diff_gate' &&
        Boolean(item.undoBaseline) &&
        !laterForeignChange(orders, item),
    ) ?? null
  );
}

/** Título curto para citar uma solicitação em mensagens e na fila. */
export function orderTitle(order: Pick<Order, 'utterance'>): string {
  const text = order.utterance?.replace(/\s+/g, ' ').trim() || 'solicitação';
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
}
