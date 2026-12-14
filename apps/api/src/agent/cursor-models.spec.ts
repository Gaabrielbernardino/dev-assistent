import { describe, expect, it } from 'vitest';
import {
  parseCursorModelsOutput,
  resolveModelSelection,
  sanitizeModelParameters,
  selectionLabel,
} from './cursor-models.js';

describe('parseCursorModelsOutput', () => {
  it('parseia agent --list-models', () => {
    const text = `
You are logged in with cursor.com.
Default model: grok-4.7
Available models:
  - default
  * grok-4.7 (default)
  - grok-4.6
  - composer-2.5
  - claude-opus-5-5
`;
    const models = parseCursorModelsOutput(text);
    expect(models.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        'grok-4.7',
        'grok-4.6',
        'composer-2.5',
        'claude-opus-5-5',
      ]),
    );
    expect(models.some((item) => item.id === 'default')).toBe(false);
  });
});

describe('resolveModelSelection', () => {
  it('defaults to auto-smart balanced when no preference', async () => {
    process.env.CURSOR_LIVE_MODELS = '0';
    const selection = await resolveModelSelection({
      preferred: null,
    });
    expect(selection.id).toBe('auto-smart');
    expect(selection.params).toEqual([
      { id: 'optimize_for', value: 'balanced' },
    ]);
  });

  it('honors preferred fixed model', async () => {
    process.env.CURSOR_LIVE_MODELS = '0';
    const selection = await resolveModelSelection({
      preferred: { id: 'composer-2.5' },
    });
    expect(selection).toEqual({ id: 'composer-2.5' });
  });
});

describe('selectionLabel', () => {
  it('formats auto mode', () => {
    expect(
      selectionLabel(
        {
          id: 'auto-smart',
          params: [{ id: 'optimize_for', value: 'intelligence' }],
        },
        [{ id: 'auto-smart', displayName: 'Auto' }],
      ),
    ).toBe('Auto · Inteligência');
  });
});

describe('sanitizeModelParameters', () => {
  it('remove context/boolean e mantém só effort + Fast', () => {
    const cleaned = sanitizeModelParameters([
      {
        id: 'context',
        displayName: 'Context',
        values: [
          { value: '256k', displayName: '256K' },
          { value: '500k', displayName: '500K' },
        ],
      },
      {
        id: 'effort',
        displayName: 'Effort',
        values: [
          { value: 'low', displayName: 'Low' },
          { value: 'high', displayName: 'High' },
          { value: 'true', displayName: 'Fast' },
        ],
      },
    ]);
    expect(cleaned?.some((p) => p.id === 'context')).toBeFalsy();
    expect(cleaned?.find((p) => p.id === 'effort')?.values.map((v) => v.value)).toEqual(
      expect.arrayContaining(['low', 'high', 'fast']),
    );
  });
});
