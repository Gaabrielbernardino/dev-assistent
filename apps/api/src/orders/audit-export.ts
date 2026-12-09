import { createHash } from 'node:crypto';
import type { Order } from './order.types.js';

export type AuditTrailExport = {
  exportedAt: string;
  version: 1;
  filters: {
    from: string | null;
    to: string | null;
    projectSlug: string | null;
  };
  orders: AuditTrailOrder[];
};

export type AuditTrailOrder = {
  id: string;
  createdAt: string;
  updatedAt: string;
  projectSlug: string | null;
  workSessionId: string | null;
  status: Order['status'];
  executionState: Order['executionState'];
  intent: string | null;
  interpretedAction: string | null;
  confidence: number;
  risk: Order['risk'];
  highImpact: boolean;
  source: Order['source'];
  errorClass: Order['errorClass'];
  errorNextStep: string | null;
  interpretationErrorCode: string | null;
  agentProvider: Order['agentProvider'];
  gitBranch: string | null;
  retriedFromOrderId: string | null;
  utteranceHash: string | null;
  utteranceLen: number;
  messagePreview: string | null;
  decisionAudit: Order['decisionAudit'];
  timing: {
    executionStartedAt: string | null;
    resolvedAt: string | null;
  };
};

const TERMINAL: Order['status'][] = [
  'done',
  'failed',
  'cancelled',
  'rejected',
  'error',
  'undone',
];

function hashUtterance(utterance: string): string {
  return createHash('sha256').update(utterance).digest('hex').slice(0, 16);
}

function preview(text: string | null | undefined, max = 120): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  // Evita paths absolutos no export.
  const redacted = trimmed
    .replace(/[A-Za-z]:\\[^\s]+/g, '[path]')
    .replace(/\/(?:Users|home|tmp|var)\/[^\s]+/g, '[path]');
  return redacted.length > max
    ? `${redacted.slice(0, max - 1).trimEnd()}…`
    : redacted;
}

export function toAuditTrailOrder(order: Order): AuditTrailOrder {
  const utterance = order.utterance?.trim() || '';
  return {
    id: order.id,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    projectSlug: order.projectSlug,
    workSessionId: order.workSessionId,
    status: order.status,
    executionState: order.executionState,
    intent: order.intent,
    interpretedAction: order.interpretedAction,
    confidence: order.confidence,
    risk: order.risk,
    highImpact: order.highImpact,
    source: order.source,
    errorClass: order.errorClass,
    errorNextStep: order.errorNextStep,
    interpretationErrorCode: order.interpretationErrorCode,
    agentProvider: order.agentProvider,
    gitBranch: order.gitBranch,
    retriedFromOrderId: order.retriedFromOrderId,
    utteranceHash: utterance ? hashUtterance(utterance) : null,
    utteranceLen: utterance.length,
    messagePreview: preview(order.message),
    decisionAudit: order.decisionAudit
      ? {
          ...order.decisionAudit,
          // utteranceSummary já vem truncado; garante sem path.
          utteranceSummary: preview(order.decisionAudit.utteranceSummary, 180),
        }
      : null,
    timing: {
      executionStartedAt: order.executionStartedAt,
      resolvedAt: TERMINAL.includes(order.status) ? order.updatedAt : null,
    },
  };
}

export function buildAuditTrailExport(
  orders: Order[],
  filters: {
    from?: string | null;
    to?: string | null;
    projectSlug?: string | null;
  } = {},
): AuditTrailExport {
  const fromMs = filters.from ? Date.parse(filters.from) : NaN;
  const toMs = filters.to ? Date.parse(filters.to) : NaN;
  const projectSlug = filters.projectSlug?.trim() || null;

  const filtered = orders.filter((order) => {
    if (projectSlug && order.projectSlug !== projectSlug) return false;
    const created = Date.parse(order.createdAt);
    if (Number.isFinite(fromMs) && created < fromMs) return false;
    if (Number.isFinite(toMs) && created > toMs) return false;
    return true;
  });

  return {
    exportedAt: new Date().toISOString(),
    version: 1,
    filters: {
      from: filters.from ?? null,
      to: filters.to ?? null,
      projectSlug,
    },
    orders: filtered
      .map(toAuditTrailOrder)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
