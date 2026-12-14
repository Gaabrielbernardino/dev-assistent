import { describe, expect, it } from 'vitest';
import { isCliKeepaliveLine } from './cli-stream-activity.js';

describe('isCliKeepaliveLine', () => {
  it('não trata stderr como keepalive', () => {
    expect(
      isCliKeepaliveLine(
        'stderr',
        JSON.stringify({ type: 'rate_limit_event' }),
      ),
    ).toBe(false);
  });

  it('detecta rate_limit e system (não-init)', () => {
    expect(
      isCliKeepaliveLine(
        'stdout',
        JSON.stringify({ type: 'rate_limit_event' }),
      ),
    ).toBe(true);
    expect(
      isCliKeepaliveLine(
        'stdout',
        JSON.stringify({ type: 'system', subtype: 'hook' }),
      ),
    ).toBe(true);
  });

  it('system init e tool_use contam como progresso', () => {
    expect(
      isCliKeepaliveLine(
        'stdout',
        JSON.stringify({ type: 'system', subtype: 'init' }),
      ),
    ).toBe(false);
    expect(
      isCliKeepaliveLine(
        'stdout',
        JSON.stringify({
          type: 'assistant',
          message: {
            content: [{ type: 'tool_use', name: 'Bash', input: {} }],
          },
        }),
      ),
    ).toBe(false);
  });

  it('texto humano e JSON inválido não são keepalive', () => {
    expect(isCliKeepaliveLine('stdout', 'Rodando…')).toBe(false);
    expect(isCliKeepaliveLine('stdout', '{broken')).toBe(false);
  });
});
