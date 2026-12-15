import { describe, expect, it } from 'vitest';
import type { Methodology } from './build-methodology.js';
import {
  goalTitle,
  looksLikeBuildGoal,
  planFromMethodology,
  planHeuristic,
} from './build-planner.js';

describe('looksLikeBuildGoal', () => {
  it.each([
    'Quero um app de tarefas com login',
    'quero construir uma landing para o meu café',
    'Vamos criar um sistema de agendamento',
    'crie um site de portfólio',
    'preciso de um dashboard de vendas',
    'faz um CRUD de clientes do zero',
  ])('“%s” vira objetivo', (text) => {
    expect(looksLikeBuildGoal(text)).toBe(true);
  });

  it.each([
    'revisa o projeto',
    'faz o login',
    'corrige o bug do botão',
    'commit e push',
    'quero criar um app e fazer deploy',
    'cria uma branch nova',
    '',
  ])('“%s” fica no Ask', (text) => {
    expect(looksLikeBuildGoal(text)).toBe(false);
  });
});

describe('goalTitle', () => {
  it('remove preâmbulo e artigo', () => {
    expect(goalTitle('Quero um app de tarefas com login.')).toBe('App de tarefas com login');
    expect(goalTitle('vamos criar uma landing pro meu café')).toBe('Landing pro meu café');
  });

  it('mantém texto sem preâmbulo', () => {
    expect(goalTitle('Painel de vendas')).toBe('Painel de vendas');
  });
});

describe('planHeuristic', () => {
  it('repo vazio com login: estrutura, login, núcleo, testes, verificação', () => {
    const plan = planHeuristic({
      utterance: 'Quero um app de tarefas com login',
      projectSlug: 'tarefas',
      repoEmpty: true,
    });
    expect(plan.steps.map((s) => s.title)).toEqual([
      'Estrutura inicial',
      'Login e autenticação',
      'Funcionalidade principal',
      'Testes básicos',
      'Verificar localmente',
    ]);
    expect(plan.steps.map((s) => s.index)).toEqual([1, 2, 3, 4, 5]);
    expect(plan.milestones).toHaveLength(plan.steps.length);
    expect(plan.planSummary).toContain('Não vou fazer commit nem push.');
  });

  it('sempre gera entre 3 e 7 passos, nenhum de alto impacto', () => {
    const small = planHeuristic({ utterance: 'exportar CSV', projectSlug: 'p', repoEmpty: false });
    const big = planHeuristic({
      utterance: 'quero uma landing com login',
      projectSlug: 'p',
      repoEmpty: true,
    });
    for (const plan of [small, big]) {
      expect(plan.steps.length).toBeGreaterThanOrEqual(3);
      expect(plan.steps.length).toBeLessThanOrEqual(7);
      expect(plan.steps.every((s) => !s.highImpact)).toBe(true);
      expect(plan.steps.every((s) => s.limitsSummary)).toBe(true);
    }
  });

  it('instruções não pedem commit, push ou deploy', () => {
    const plan = planHeuristic({
      utterance: 'quero uma landing com login',
      projectSlug: 'p',
      repoEmpty: true,
    });
    for (const s of plan.steps) {
      expect(s.instruction).not.toMatch(/\b(commit|push|deploy|publi)/i);
    }
  });
});

describe('planFromMethodology', () => {
  const brief: Methodology = {
    id: 'builder-brief',
    kind: 'skill',
    label: 'builder-brief',
    source: { type: 'local', ref: 'builder-brief' },
    snapshotVersion: 1,
    stages: [
      {
        id: 'concepcao',
        label: 'Concepção',
        description: 'Explorar a ideia.',
        allows: ['questions', 'docs'],
        exit: 'Problema e hipótese claros',
        requiresApprovalToLeave: true,
        extraGates: [],
        defaultCapability: 'docs',
      },
      {
        id: 'definicao',
        label: 'Definição',
        description: 'Fechar escopo.',
        allows: ['questions', 'docs', 'plan'],
        exit: 'Escopo escrito',
        requiresApprovalToLeave: true,
        extraGates: [],
        defaultCapability: 'docs',
      },
      {
        id: 'implementacao',
        label: 'Implementação',
        description: 'Codificar o MVP.',
        allows: ['code', 'recipes', 'tests'],
        exit: 'MVP codificado',
        requiresApprovalToLeave: true,
        extraGates: [],
        defaultCapability: 'code',
      },
    ],
  };

  it('usa os labels das etapas da skill, não o plano Auto', () => {
    const plan = planFromMethodology({
      utterance: 'Landing page baseada na DeepMind',
      projectSlug: 'teste-app',
      methodology: brief,
    });
    expect(plan.steps.map((s) => s.title)).toEqual([
      'Concepção',
      'Definição',
      'Implementação',
    ]);
    expect(plan.planSummary).toContain('builder-brief');
    expect(plan.planSummary).not.toContain('Estrutura inicial');
  });
});
