import { describe, expect, it } from 'vitest';
import { progressFromStreamEvent } from './agent-progress.js';

describe('progressFromStreamEvent', () => {
  it('mapeia tool_call running para fase legível', () => {
    const progress = progressFromStreamEvent(
      { type: 'tool_call', name: 'grep', status: 'running' },
      null,
    );
    expect(progress?.phase).toMatch(/buscando/i);
    expect(progress?.toolName).toBe('grep');
    expect(progress?.eventCount).toBe(1);

    expect(
      progressFromStreamEvent(
        { type: 'tool_call', name: 'edit', status: 'running' },
        null,
      )?.phase,
    ).toMatch(/editando/i);
  });

  it('mapeia task e status', () => {
    expect(
      progressFromStreamEvent({ type: 'task', text: 'Editing files' }, null)
        ?.phase,
    ).toBe('Editing files');
    expect(
      progressFromStreamEvent({ type: 'status', status: 'RUNNING' }, null)
        ?.phase,
    ).toMatch(/execução/i);
  });

  it('ignora assistant sem texto', () => {
    expect(
      progressFromStreamEvent(
        { type: 'assistant', message: { content: [{ type: 'tool_use' }] } },
        null,
      ),
    ).toBeNull();
  });
});
