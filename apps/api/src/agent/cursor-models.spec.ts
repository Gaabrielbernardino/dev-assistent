import { describe, expect, it, vi } from 'vitest';
import { resolveModelSelection, selectionLabel } from './cursor-models.js';

vi.mock('@cursor/sdk', () => ({
  Cursor: {
    models: {
      list: vi.fn(async () => [
        {
          id: 'auto-smart',
          displayName: 'Auto',
          parameters: [
            {
              id: 'optimize_for',
              values: [
                { value: 'cost' },
                { value: 'balanced' },
                { value: 'intelligence' },
              ],
            },
          ],
        },
        { id: 'composer-2.5', displayName: 'Composer 2.5' },
      ]),
    },
  },
}));

describe('resolveModelSelection', () => {
  it('defaults to auto-smart balanced when no preference', async () => {
    const selection = await resolveModelSelection({
      preferred: null,
      apiKey: 'test-key',
    });
    expect(selection.id).toBe('auto-smart');
    expect(selection.params).toEqual([
      { id: 'optimize_for', value: 'balanced' },
    ]);
  });

  it('honors preferred fixed model', async () => {
    const selection = await resolveModelSelection({
      preferred: { id: 'composer-2.5' },
      apiKey: 'test-key',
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
