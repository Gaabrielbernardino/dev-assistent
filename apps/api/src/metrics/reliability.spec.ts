import { describe, expect, it } from 'vitest';
import type { Order } from '../orders/order.types.js';
import { computeReliabilityMetrics } from './reliability.js';

function order(partial: Partial<Order>): Order {
  const now = Date.now();
  return {
    id: partial.id ?? 'x',
    utterance: 'x',
    source: 'text',
    projectSlug: 'dev-assistent',
    intent: 'review',
    interpretedAction: 'review',
    confidence: 0.9,
    risk: 'low',
    reason: null,
    alternatives: [],
    highImpact: false,
    status: 'done',
    executionState: 'finished',
    errorClass: null,
    errorNextStep: null,
    interpretationErrorCode: null,
    retriedFromOrderId: null,
    gitBranch: null,
    deferredUntil: null,
    deferReason: null,
    confirmationPrompt: null,
    commitMessage: null,
    message: null,
    agentSummary: null,
    followUps: [],
    agentProgress: null,
    agentUsage: null,
    executionStartedAt: null,
    agentProvider: 'cursor',
    agentRunId: null,
    agentId: null,
    workSessionId: null,
    undoBaseline: null,
    attachments: [],
    decisionAudit: null,
    createdAt: new Date(now - 60_000).toISOString(),
    updatedAt: new Date(now).toISOString(),
    ...partial,
  };
}

describe('computeReliabilityMetrics', () => {
  it('computes success confirmation and cancel rates', () => {
    const metrics = computeReliabilityMetrics([
      order({ id: '1', status: 'done' }),
      order({
        id: '2',
        status: 'cancelled',
        decisionAudit: {
          action: 'confirm',
          actor: 'desk-user',
          decidedAt: new Date().toISOString(),
          projectSlug: 'dev-assistent',
          workSessionId: null,
          risk: 'high',
          reason: null,
          interpretedAction: 'commit',
          confirmationPrompt: 'ok',
          utteranceSummary: null,
        },
      }),
      order({
        id: '3',
        status: 'failed',
        intent: 'commit',
        interpretationErrorCode: null,
      }),
      order({
        id: '4',
        status: 'error',
        interpretationErrorCode: 'unknown_intent',
      }),
    ]);

    expect(metrics.totals.orders).toBe(4);
    expect(metrics.totals.successRate).toBe(0.25);
    expect(metrics.totals.cancelRate).toBe(0.25);
    expect(metrics.totals.confirmationRate).toBeGreaterThan(0);
    expect(metrics.byIntent.some((b) => b.key === 'review')).toBe(true);
    expect(
      metrics.byInterpretationError.find((b) => b.code === 'unknown_intent')
        ?.count,
    ).toBe(1);
  });

  it('counts highImpactSource buckets', () => {
    const metrics = computeReliabilityMetrics([
      order({
        id: 'a',
        highImpact: true,
        highImpactSource: 'operation',
        intent: 'commit',
      }),
      order({
        id: 'b',
        highImpact: true,
        highImpactSource: 'diff',
        interpretationErrorCode: 'high_impact_diff_gate',
      }),
      order({ id: 'c', highImpact: true }),
      order({ id: 'd', highImpact: false }),
    ]);
    expect(
      metrics.byHighImpactSource.find((b) => b.source === 'operation')?.count,
    ).toBe(1);
    expect(
      metrics.byHighImpactSource.find((b) => b.source === 'diff')?.count,
    ).toBe(1);
    expect(
      metrics.byHighImpactSource.find((b) => b.source === 'unspecified')
        ?.count,
    ).toBe(1);
  });
});
