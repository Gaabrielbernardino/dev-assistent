import { describe, expect, it } from 'vitest';
import {
  cliModelFlags,
  groupModelsByEffort,
  parseAgyModelsOutput,
} from './provider-models.js';

describe('provider-models', () => {
  it('agrupa variantes Low/Medium/High do agy', () => {
    const models = parseAgyModelsOutput(`
Fetching available models...
gemini-4-neon-high	Gemini 4 Neon (High)
gemini-4-neon-medium	Gemini 4 Neon (Medium)
gemini-4-neon-low	Gemini 4 Neon (Low)
gemini-pro-orchestrator	Orchestrator (Carbon)
`);
    const neon = models.find((item) => item.id === 'gemini-4-neon');
    expect(neon?.displayName).toMatch(/Gemini 4 Neon/i);
    expect(neon?.parameters?.[0]?.id).toBe('effort');
    expect(neon?.parameters?.[0]?.values.map((v) => v.value)).toEqual([
      'low',
      'medium',
      'high',
    ]);
    expect(models.some((item) => item.id === 'gemini-pro-orchestrator')).toBe(
      true,
    );
  });

  it('groupModelsByEffort ordena níveis', () => {
    const grouped = groupModelsByEffort([
      { id: 'x-high', displayName: 'X (High)' },
      { id: 'x-low', displayName: 'X (Low)' },
    ]);
    expect(grouped[0]?.parameters?.[0]?.values.map((v) => v.value)).toEqual([
      'low',
      'high',
    ]);
  });

  it('cliModelFlags extrai model + effort', () => {
    expect(
      cliModelFlags({
        id: 'gemini-4-neon',
        params: [{ id: 'effort', value: 'high' }],
      }),
    ).toEqual({ model: 'gemini-4-neon', effort: 'high' });
    expect(cliModelFlags({ id: 'auto-smart' })).toEqual({
      model: null,
      effort: null,
    });
  });
});
