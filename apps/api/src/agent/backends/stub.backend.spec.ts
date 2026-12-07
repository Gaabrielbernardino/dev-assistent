import { describe, expect, it } from 'vitest';
import { stubBackend } from './stub.backend.js';

describe('stubBackend', () => {
  it('executa e devolve resumo sem alterar arquivos', async () => {
    const phases: string[] = [];
    const result = await stubBackend.run('order-stub-1', {
      utterance: 'revisar auth',
      intent: 'review',
      projectName: 'demo',
      localPath: '/tmp/demo',
      onProgress: (progress) => {
        phases.push(progress.phase);
      },
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toMatch(/stub/i);
    expect(result.runUsage?.modelId).toBe('stub');
    expect(phases.length).toBeGreaterThan(0);
  });

  it('respeita cancel durante a simulação', async () => {
    const orderId = 'order-stub-cancel';
    const run = stubBackend.run(orderId, {
      utterance: 'teste',
      intent: 'unknown',
      projectName: 'demo',
      localPath: '/tmp/demo',
    });
    await stubBackend.cancel(orderId);
    const result = await run;
    expect(result.ok).toBe(false);
    expect(result.cancelled).toBe(true);
  });
});
