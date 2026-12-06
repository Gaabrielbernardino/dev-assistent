import { describe, expect, it } from 'vitest';
import { RunUsageTracker, formatUsd } from './run-usage.js';

describe('RunUsageTracker', () => {
  it('tracks task and usage events', () => {
    const tracker = new RunUsageTracker('composer-2.5');
    tracker.ingest({ type: 'task', text: 'Explorar repo', status: 'running' });
    tracker.ingest({
      type: 'usage',
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 150,
      },
    });

    const snap = tracker.snapshot();
    expect(snap.tasks).toHaveLength(1);
    expect(snap.tasks[0]?.label).toBe('Explorar repo');
    expect(snap.tasks[0]?.usage?.totalTokens).toBe(150);
    expect(snap.tasks[0]?.modelId).toBe('composer-2.5');
  });

  it('finalizes cost from agent usage', () => {
    const tracker = new RunUsageTracker();
    tracker.ingest({ type: 'task', text: 'Build' });
    const snap = tracker.finalize(
      { model: { id: 'gpt-5' }, usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
      {
        cost: { chargedCents: 42 },
        runs: [
          {
            runId: 'r1',
            usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
            cost: { chargedCents: 42 },
          },
        ],
      },
    );
    expect(snap.costUsd).toBeCloseTo(0.42);
    expect(snap.tasks[0]?.costUsd).toBeCloseTo(0.42);
  });
});

describe('formatUsd', () => {
  it('formats dollars', () => {
    expect(formatUsd(1.2)).toBe('$1.20');
  });
});