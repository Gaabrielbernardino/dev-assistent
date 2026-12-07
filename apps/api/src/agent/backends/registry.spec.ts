import { afterEach, describe, expect, it } from 'vitest';
import {
  getAgentBackend,
  listAgentBackends,
  resolveAgentBackendId,
} from './registry.js';

describe('agent backend registry', () => {
  const previous = process.env.AGENT_PROVIDER;

  afterEach(() => {
    if (previous === undefined) delete process.env.AGENT_PROVIDER;
    else process.env.AGENT_PROVIDER = previous;
  });

  it('lista cursor, stub e CLIs', () => {
    const ids = listAgentBackends().map((item) => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'cursor',
        'stub',
        'antigravity',
        'claude-code',
        'codex',
      ]),
    );
  });

  it('resolve preferência explícita sobre env', () => {
    process.env.AGENT_PROVIDER = 'cursor';
    expect(resolveAgentBackendId('stub')).toBe('stub');
    expect(getAgentBackend('stub').id).toBe('stub');
  });

  it('usa AGENT_PROVIDER e cai em cursor', () => {
    process.env.AGENT_PROVIDER = 'stub';
    expect(resolveAgentBackendId(null)).toBe('stub');
    delete process.env.AGENT_PROVIDER;
    expect(resolveAgentBackendId(undefined)).toBe('cursor');
    expect(resolveAgentBackendId('nope')).toBe('cursor');
  });
});
