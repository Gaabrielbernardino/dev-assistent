import { describe, expect, it } from 'vitest';
import {
  cliModelFlags,
  cliModelFlagsForCatalog,
  groupModelsByEffort,
  listProviderModels,
  parseAgyModelsOutput,
  parseClaudeModelCatalog,
  sanitizePreferredSelection,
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
Não entendi a solicitação.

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

  it('claude-code lista modelos do cache local ou do fallback curado', async () => {
    const result = await listProviderModels('claude-code');
    expect(['live', 'fallback']).toContain(result.source);
    expect(result.models.length).toBeGreaterThanOrEqual(3);
    expect(result.models.every((item) => item.id.startsWith('claude-'))).toBe(
      true,
    );
    expect(
      result.models.some((item) =>
        /opus-5-5|sonnet-5-5|fable-5-2|haiku-5-5|opus-4-5/i.test(item.id),
      ),
    ).toBe(true);
    expect(
      result.models.some((item) => /significa|aguardando/i.test(item.displayName)),
    ).toBe(false);
  });

  it('parseia o model-catalog do Claude Code (main + overflow)', () => {
    const models = parseClaudeModelCatalog(
      JSON.stringify({
        catalog: {
          config: {
            models: [
              {
                id: 'claude-opus-5-5',
                name: 'Opus 5.5',
                section: 'main',
                thinking: {
                  effort_options: [
                    { id: 'low' },
                    { id: 'medium' },
                    { id: 'high' },
                    { id: 'xhigh' },
                    { id: 'max' },
                  ],
                },
              },
              {
                id: 'claude-haiku-4-5-20251001',
                name: 'Haiku 4.5',
                section: 'overflow',
              },
              {
                id: 'claude-sonnet-5-5',
                name: 'Sonnet 5.5',
                section: 'main',
                runtime: { effort_levels: ['low', 'high', 'max'] },
              },
            ],
          },
        },
      }),
    );
    expect(models.map((item) => item.id)).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-4-5-20251001',
    ]);
    expect(
      models[0]?.parameters?.[0]?.values.map((item) => item.value),
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(
      models[1]?.parameters?.[0]?.values.map((item) => item.value),
    ).toEqual(['low', 'high', 'max']);
    expect(
      models[2]?.parameters?.[0]?.values.map((item) => item.value),
    ).toEqual(['low', 'medium', 'high']);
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

  it('sanitizePreferredSelection remove effort de modelo sem o param', () => {
    const models = [
      { id: 'claude-sonnet-3-5', displayName: 'Claude Sonnet 3.5' },
      {
        id: 'gemini-4-neon',
        displayName: 'Gemini 4 Neon',
        parameters: [
          {
            id: 'effort',
            values: [
              { value: 'low' },
              { value: 'medium' },
              { value: 'high' },
            ],
          },
        ],
      },
    ];
    expect(
      sanitizePreferredSelection(
        {
          id: 'claude-sonnet-3-5',
          params: [{ id: 'effort', value: 'high' }],
        },
        models,
      ),
    ).toEqual({ id: 'claude-sonnet-3-5' });
    expect(
      sanitizePreferredSelection(
        {
          id: 'gemini-4-neon',
          params: [{ id: 'effort', value: 'high' }],
        },
        models,
      ),
    ).toEqual({
      id: 'gemini-4-neon',
      params: [{ id: 'effort', value: 'high' }],
    });
    expect(
      sanitizePreferredSelection({ id: 'modelo-fantasma' }, models),
    ).toBeNull();
  });

  it('cliModelFlagsForCatalog não manda --effort fora do catálogo', () => {
    const models = [
      { id: 'claude-sonnet-3-5', displayName: 'Claude Sonnet 3.5' },
    ];
    expect(
      cliModelFlagsForCatalog(
        {
          id: 'claude-sonnet-3-5',
          params: [{ id: 'effort', value: 'high' }],
        },
        models,
      ),
    ).toEqual({ model: 'claude-sonnet-3-5', effort: null });
    expect(
      cliModelFlagsForCatalog(
        {
          id: 'modelo-fantasma',
          params: [{ id: 'effort', value: 'high' }],
        },
        models,
      ),
    ).toEqual({ model: 'modelo-fantasma', effort: null });
  });
});
