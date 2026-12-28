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

  it('lista cursor e CLIs (sem stub)', () => {
    const ids = listAgentBackends().map((item) => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'cursor',
        'antigravity',
        'claude-code',
        'codex',
        'ollama',
      ]),
    );
    expect(ids).not.toContain('stub');
  });

  it('resolve preferência explícita sobre env', () => {
    process.env.AGENT_PROVIDER = 'cursor';
    expect(resolveAgentBackendId('codex')).toBe('codex');
    expect(getAgentBackend('codex').id).toBe('codex');
  });

  it('mapeia stub legado para cursor', () => {
    expect(resolveAgentBackendId('stub')).toBe('cursor');
    process.env.AGENT_PROVIDER = 'stub';
    expect(resolveAgentBackendId(null)).toBe('cursor');
  });

  it('usa AGENT_PROVIDER e cai em cursor', () => {
    process.env.AGENT_PROVIDER = 'antigravity';
    expect(resolveAgentBackendId(null)).toBe('antigravity');
    delete process.env.AGENT_PROVIDER;
    expect(resolveAgentBackendId(undefined)).toBe('cursor');
    expect(resolveAgentBackendId('nope')).toBe('cursor');
  });
});
