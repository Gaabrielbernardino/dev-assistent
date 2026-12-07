import { describe, expect, it, vi } from 'vitest';
import {
  resolveModelSelection,
  sanitizeModelParameters,
  selectionLabel,
} from './cursor-models.js';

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
          { value: 'medium', displayName: 'Medium' },
          { value: 'high', displayName: 'High' },
          { value: 'xhigh', displayName: 'Extra High' },
          { value: 'false', displayName: 'false' },
          { value: '300k', displayName: '300K' },
        ],
      },
      {
        id: 'fast',
        displayName: 'Fast',
        values: [
          { value: 'true', displayName: 'Fast' },
          { value: 'false', displayName: 'false' },
        ],
      },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned?.[0]?.id).toBe('effort');
    expect(cleaned?.[0]?.values.map((item) => item.value)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'fast',
    ]);
    expect(cleaned?.[0]?.values.some((item) => item.displayName === 'Fast')).toBe(
      true,
    );
  });
});
