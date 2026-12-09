import { describe, expect, it } from 'vitest';
import { buildAuditTrailExport } from './audit-export.js';
import type { Order } from './order.types.js';

function sampleOrder(partial: Partial<Order> = {}): Order {
  return {
    id: 'o1',
    utterance: 'revise C:\\Users\\gabri\\secret\\repo',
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
    gitBranch: 'main',
    deferredUntil: null,
    deferReason: null,
    confirmationPrompt: null,
    commitMessage: null,
    message: 'ok em C:\\Users\\gabri\\secret',
    agentSummary: null,
    followUps: [],
    agentProgress: null,
    agentUsage: null,
    executionStartedAt: null,
    agentProvider: 'cursor',
    agentRunId: null,
    agentId: null,
    workSessionId: 'ws-1',
    undoBaseline: null,
    attachments: [],
    decisionAudit: {
      action: 'confirm',
      actor: 'desk-user',
      decidedAt: new Date().toISOString(),
      projectSlug: 'dev-assistent',
      workSessionId: 'ws-1',
      risk: 'low',
      reason: null,
      interpretedAction: 'review',
      confirmationPrompt: null,
      utteranceSummary: 'revise C:\\Users\\gabri\\secret\\repo',
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

describe('buildAuditTrailExport', () => {
  it('masks paths and hashes utterance', () => {
    const exported = buildAuditTrailExport([sampleOrder()]);
    expect(exported.version).toBe(1);
    expect(exported.orders).toHaveLength(1);
    const row = exported.orders[0]!;
    expect(row.utteranceHash).toBeTruthy();
    expect(JSON.stringify(row)).not.toMatch(/C:\\\\Users/);
    expect(row.messagePreview).toContain('[path]');
    expect(row.decisionAudit?.utteranceSummary).toContain('[path]');
  });
});
