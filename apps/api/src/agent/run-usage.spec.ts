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

  it('accumulates multiple usage events on the same task', () => {
    const tracker = new RunUsageTracker('m1');
    tracker.ingest({ type: 'task', text: 'Step A' });
    tracker.ingest({
      type: 'usage',
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
    tracker.ingest({
      type: 'usage',
      usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
    });
    expect(tracker.snapshot().tasks[0]?.usage?.totalTokens).toBe(45);
  });

  it('splits total cost across tasks by token share', () => {
    const tracker = new RunUsageTracker();
    tracker.ingest({ type: 'task', text: 'A' });
    tracker.ingest({
      type: 'usage',
      usage: { inputTokens: 100, outputTokens: 0, totalTokens: 100 },
    });
    tracker.ingest({ type: 'task', text: 'B' });
    tracker.ingest({
      type: 'usage',
      usage: { inputTokens: 300, outputTokens: 0, totalTokens: 300 },
    });
    const snap = tracker.finalize(
      { model: { id: 'gpt' }, usage: null },
      { cost: { chargedCents: 100 } },
    );
    expect(snap.tasks[0]?.costUsd).toBeCloseTo(0.25);
    expect(snap.tasks[1]?.costUsd).toBeCloseTo(0.75);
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