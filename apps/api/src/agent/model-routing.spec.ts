import { describe, expect, it } from 'vitest';
import {
  applyPreference,
  classifyModel,
  pickModelForTier,
  routeModel,
  scorePrompt,
  tierFromScore,
  type RoutableModel,
} from './model-routing.js';

function withEffort(id: string, levels: string[]): RoutableModel {
  return {
    id,
    parameters: [
      { id: 'effort', values: levels.map((value) => ({ value })) },
    ],
  };
}

const CLAUDE: RoutableModel[] = [
  withEffort('claude-opus-5-5', ['low', 'medium', 'high', 'xhigh', 'max']),
  withEffort('claude-sonnet-5-5', ['low', 'medium', 'high', 'xhigh', 'max']),
  withEffort('claude-haiku-5-5', ['low', 'medium', 'high']),
];

const BASE = {
  preference: 'balanced',
  provider: 'claude-code',
  models: CLAUDE,
} as const;

describe('classifyModel', () => {
  it('classifica pela família', () => {
    expect(classifyModel({ id: 'claude-haiku-5-5' })).toBe('light');
    expect(classifyModel({ id: 'claude-sonnet-5-5' })).toBe('standard');
    expect(classifyModel({ id: 'claude-opus-5-5' })).toBe('heavy');
    expect(classifyModel({ id: 'gemini-4-pro' })).toBe('heavy');
    expect(classifyModel({ id: 'gpt-5-mini' })).toBe('light');
  });
});

describe('tiers', () => {
  it('mapeia score para camada', () => {
    expect(tierFromScore(-2)).toBe('light');
    expect(tierFromScore(0)).toBe('light');
    expect(tierFromScore(1)).toBe('standard');
    expect(tierFromScore(3)).toBe('standard');
    expect(tierFromScore(4)).toBe('heavy');
  });

  it('preferência desloca uma camada, com limites', () => {
    expect(applyPreference('standard', 'economy')).toBe('light');
    expect(applyPreference('standard', 'quality')).toBe('heavy');
    expect(applyPreference('light', 'economy')).toBe('light');
    expect(applyPreference('heavy', 'quality')).toBe('heavy');
    expect(applyPreference('standard', 'balanced')).toBe('standard');
  });
});

describe('routeModel — tabela prompt → camada', () => {
  const cases: Array<{
    name: string;
    utterance: string;
    intent?: string;
    tier: 'light' | 'standard' | 'heavy';
    model: string;
    effort: string;
  }> = [
    {
      name: 'pergunta curta',
      utterance: 'O que faz o roteador de capability?',
      intent: 'question',
      tier: 'light',
      model: 'claude-haiku-5-5',
      effort: 'low',
    },
    {
      name: 'typo',
      utterance: 'Corrige o typo no título da tela de login',
      intent: 'implement',
      tier: 'light',
      model: 'claude-haiku-5-5',
      effort: 'low',
    },
    {
      name: 'feature comum',
      utterance:
        'Adiciona um campo de busca na lista de projetos que filtra pelo nome enquanto o usuário digita',
      intent: 'implement',
      tier: 'standard',
      model: 'claude-sonnet-5-5',
      effort: 'medium',
    },
    {
      name: 'refatoração de arquitetura',
      utterance:
        'Refatorar a arquitetura do módulo de pedidos e migrar o armazenamento para outro formato, mantendo compatibilidade',
      intent: 'implement',
      tier: 'heavy',
      model: 'claude-opus-5-5',
      effort: 'high',
    },
    {
      name: 'race condition',
      utterance:
        'Investigar a race condition na gravação de sessões que apaga o vínculo das solicitações',
      intent: 'implement',
      tier: 'heavy',
      model: 'claude-opus-5-5',
      effort: 'high',
    },
  ];

  for (const item of cases) {
    it(item.name, () => {
      const decision = routeModel({
        ...BASE,
        utterance: item.utterance,
        intent: item.intent,
      });
      expect(decision.tier).toBe(item.tier);
      expect(decision.model?.id).toBe(item.model);
      expect(decision.model?.params).toEqual([
        { id: 'effort', value: item.effort },
      ]);
      expect(decision.reason).toMatch(/^Camada /);
    });
  }

  it('é determinístico', () => {
    const input = { ...BASE, utterance: 'Ajusta o padding do card', intent: 'implement' };
    expect(routeModel(input)).toEqual(routeModel(input));
  });
});

describe('sinais de escopo', () => {
  it('vários arquivos e lista de passos sobem a pontuação', () => {
    const plain = scorePrompt({ utterance: 'Atualiza a validação do formulário', intent: 'implement' });
    const wide = scorePrompt({
      utterance: [
        'Atualiza a validação nos arquivos a.ts, b.ts, c.ts e d.ts:',
        '1. extrair helper',
        '2. cobrir com testes',
        '3. remover duplicação',
      ].join('\n'),
      intent: 'implement',
    });
    expect(wide.score).toBeGreaterThan(plain.score);
    expect(wide.signals.join(' ')).toContain('4 arquivos');
    expect(wide.signals.join(' ')).toContain('3 passos');
  });

  it('nova tentativa após falha sobe a pontuação', () => {
    const input = { utterance: 'Corrige o erro ao salvar o projeto na tela', intent: 'implement' };
    expect(
      scorePrompt({ ...input, retryAfterFailure: true }).score,
    ).toBe(scorePrompt(input).score + 1);
  });
});

describe('preferência', () => {
  const utterance =
    'Adiciona um campo de busca na lista de projetos que filtra pelo nome enquanto o usuário digita';

  it('Economizar escolhe camada mais leve', () => {
    const decision = routeModel({ ...BASE, preference: 'economy', utterance, intent: 'implement' });
    expect(decision.baseTier).toBe('standard');
    expect(decision.tier).toBe('light');
    expect(decision.model?.id).toBe('claude-haiku-5-5');
    expect(decision.reason).toContain('Economizar');
  });

  it('Qualidade escolhe camada mais pesada', () => {
    const decision = routeModel({ ...BASE, preference: 'quality', utterance, intent: 'implement' });
    expect(decision.tier).toBe('heavy');
    expect(decision.model?.id).toBe('claude-opus-5-5');
    expect(decision.reason).toContain('Qualidade');
  });
});

describe('pickModelForTier', () => {
  it('catálogo vazio → null', () => {
    expect(pickModelForTier('standard', [])).toBeNull();
  });

  it('sem modelo na classe, usa a mais próxima', () => {
    const onlyHeavy = [withEffort('claude-opus-5-5', ['low', 'medium', 'high'])];
    expect(pickModelForTier('light', onlyHeavy)).toEqual({
      id: 'claude-opus-5-5',
      params: [{ id: 'effort', value: 'low' }],
    });
  });

  it('esforço indisponível cai no mais próximo', () => {
    const models = [withEffort('claude-opus-4-6', ['low', 'max'])];
    // heavy quer "high": empate entre low e max → prefere o mais baixo? high=2, max=4 (dist 2), low=0 (dist 2) → low
    expect(pickModelForTier('heavy', models)?.params).toEqual([
      { id: 'effort', value: 'low' },
    ]);
  });

  it('Codex (só modelo padrão): mantém o modelo e ajusta o esforço', () => {
    const codex = [withEffort('auto', ['low', 'medium', 'high'])];
    expect(pickModelForTier('heavy', codex)).toEqual({
      id: 'auto',
      params: [{ id: 'effort', value: 'high' }],
    });
  });

  it('modelo sem parâmetro de esforço devolve só o id', () => {
    expect(pickModelForTier('standard', [{ id: 'composer-1' }])).toEqual({
      id: 'composer-1',
    });
  });
});
