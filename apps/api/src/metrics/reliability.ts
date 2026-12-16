import type { Order } from '../orders/order.types.js';

const RESOLVED: Order['status'][] = [
  'done',
  'failed',
  'cancelled',
  'rejected',
  'error',
  'undone',
];

export type ReliabilityBucket = {
  key: string;
  orders: number;
  successRate: number;
  medianTimeToResolutionMs: number | null;
  confirmationRate: number;
  cancelRate: number;
  rejectRate: number;
};

export type ReliabilityMetrics = {
  period: { from: string; to: string };
  projectSlug: string | null;
  totals: Omit<ReliabilityBucket, 'key'>;
  byIntent: ReliabilityBucket[];
  byProject: ReliabilityBucket[];
  /** Contagem de códigos de interpretação (qualidade de intenção). */
  byInterpretationError: Array<{ code: string; count: number }>;
  /** Origem do alto impacto: utterance | operation | diff. */
  byHighImpactSource: Array<{ source: string; count: number }>;
};

function isResolved(order: Order): boolean {
  return RESOLVED.includes(order.status);
}

function neededConfirmation(order: Order): boolean {
  return (
    Boolean(order.decisionAudit) ||
    Boolean(order.confirmationPrompt) ||
    order.highImpact ||
    order.status === 'needs_confirmation' ||
    order.status === 'rejected'
  );
}

function resolutionMs(order: Order): number | null {
  if (!isResolved(order)) return null;
  const start = Date.parse(order.createdAt);
  const end = Date.parse(order.updatedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  return end - start;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
  }
  return sorted[mid]!;
}

function rate(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 1000;
}

function aggregate(orders: Order[], key: string): ReliabilityBucket {
  const resolved = orders.filter(isResolved);
  const done = resolved.filter((o) => o.status === 'done').length;
  const cancelled = resolved.filter((o) => o.status === 'cancelled').length;
  const rejected = resolved.filter((o) => o.status === 'rejected').length;
  const confirmed = orders.filter(neededConfirmation).length;
  const ttrs = resolved
    .map(resolutionMs)
    .filter((v): v is number => v != null);

  return {
    key,
    orders: orders.length,
    successRate: rate(done, resolved.length),
    medianTimeToResolutionMs: median(ttrs),
    confirmationRate: rate(confirmed, orders.length),
    cancelRate: rate(cancelled, resolved.length),
    rejectRate: rate(rejected, resolved.length),
  };
}

export function computeReliabilityMetrics(
  allOrders: Order[],
  filters: {
    from?: string | null;
    to?: string | null;
    projectSlug?: string | null;
  } = {},
): ReliabilityMetrics {
  const to = filters.to?.trim() || new Date().toISOString();
  const from =
    filters.from?.trim() ||
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const projectSlug = filters.projectSlug?.trim() || null;

  const orders = allOrders.filter((order) => {
    if (projectSlug && order.projectSlug !== projectSlug) return false;
    const created = Date.parse(order.createdAt);
    if (Number.isFinite(fromMs) && created < fromMs) return false;
    if (Number.isFinite(toMs) && created > toMs) return false;
    return true;
  });

  const totals = aggregate(orders, 'all');
  const { key: _k, ...totalsWithoutKey } = totals;

  const byIntentMap = new Map<string, Order[]>();
  const byProjectMap = new Map<string, Order[]>();
  const interpCounts = new Map<string, number>();
  const highImpactSourceCounts = new Map<string, number>();

  for (const order of orders) {
    const intent = order.intent || 'unknown';
    const intentList = byIntentMap.get(intent) ?? [];
    intentList.push(order);
    byIntentMap.set(intent, intentList);

    if (!projectSlug) {
      const slug = order.projectSlug || '(none)';
      const list = byProjectMap.get(slug) ?? [];
      list.push(order);
      byProjectMap.set(slug, list);
    }

    if (order.interpretationErrorCode) {
      interpCounts.set(
        order.interpretationErrorCode,
        (interpCounts.get(order.interpretationErrorCode) ?? 0) + 1,
      );
    }

    if (order.highImpact && order.highImpactSource) {
      highImpactSourceCounts.set(
        order.highImpactSource,
        (highImpactSourceCounts.get(order.highImpactSource) ?? 0) + 1,
      );
    } else if (order.highImpact) {
      highImpactSourceCounts.set(
        'unspecified',
        (highImpactSourceCounts.get('unspecified') ?? 0) + 1,
      );
    }
  }

  return {
    period: { from, to },
    projectSlug,
    totals: totalsWithoutKey,
    byIntent: Array.from(byIntentMap.entries())
      .map(([intent, list]) => aggregate(list, intent))
      .sort((a, b) => b.orders - a.orders),
    byProject: projectSlug
      ? []
      : Array.from(byProjectMap.entries())
          .map(([slug, list]) => aggregate(list, slug))
          .sort((a, b) => b.orders - a.orders),
    byInterpretationError: Array.from(interpCounts.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count),
    byHighImpactSource: Array.from(highImpactSourceCounts.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
  };
}
