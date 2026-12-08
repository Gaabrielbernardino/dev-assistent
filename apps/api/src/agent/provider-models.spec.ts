import { describe, expect, it } from 'vitest';
import {
  cliModelFlags,
  groupModelsByEffort,
  listProviderModels,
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

  it('ignora texto conversacional do Claude (sem subcomando models)', () => {
    const models = parseAgyModelsOutput(`
Não entendi o pedido.

Você pode esclarecer o que "models" significa aqui?
Por exemplo: listar modelos disponíveis, mudar o modelo da sessão, ou outra coisa?

Aguardando a sua resposta sobre o que 'models' significa aqui.
`);
    expect(models).toEqual([]);
  });

  it('ignora linhas soltas com espaço (regex antigo poluía o chip)', () => {
    const models = parseAgyModelsOutput(
      'Aguardando esclarecimento sobre models\nclaude-sonnet-4-5\tClaude Sonnet 4.5',
    );
    expect(models.map((item) => item.id)).toEqual(['claude-sonnet-4-5']);
  });

  it('claude-code usa catálogo curado — nunca chama o CLI models', async () => {
    const result = await listProviderModels('claude-code');
    expect(result.source).toBe('fallback');
    expect(result.models.length).toBeGreaterThan(0);
    expect(result.models.every((item) => item.id.startsWith('claude-'))).toBe(
      true,
    );
    expect(
      result.models.some((item) => /significa|aguardando/i.test(item.displayName)),
    ).toBe(false);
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
