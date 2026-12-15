import { describe, expect, it } from 'vitest';
import { planFromRecipe } from './build-planner.js';
import {
  BUILTIN_RECIPES,
  findRecipe,
  parseRecipeUtterance,
  suggestRecipes,
} from './build-recipes.js';

describe('receitas nativas', () => {
  it('têm ids únicos, passos com tradutor e confirmação obrigatória', () => {
    const ids = BUILTIN_RECIPES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    for (const recipe of BUILTIN_RECIPES) {
      expect(recipe.requiresConfirmation).toBe(true);
      expect(recipe.defaultSteps.length).toBeGreaterThan(0);
      for (const step of recipe.defaultSteps) {
        expect(step.effectSummary).toMatch(/^Vou /);
        expect(step.instruction).not.toMatch(/\b(commit|push|deploy)\b/i);
      }
    }
  });

  it('acha por id e por alias falado', () => {
    expect(findRecipe('auth')?.id).toBe('auth');
    expect(findRecipe('receita de login')?.id).toBe('auth');
    expect(findRecipe('Landing Page')?.id).toBe('landing');
    expect(findRecipe('testes de fumaça')?.id).toBe('tests-smoke');
    expect(findRecipe('kubernetes')).toBeNull();
  });

  it('C5: sugere receitas parecidas', () => {
    expect(suggestRecipes('autentcação')[0].id).toBe('auth');
    expect(suggestRecipes('crude').map((r) => r.id)).toContain('crud-api');
    expect(suggestRecipes('qualquer coisa')).toHaveLength(3);
  });

  it('plano da receita preenche o projeto e não é de alto impacto', () => {
    const plan = planFromRecipe(findRecipe('auth')!, 'loja');
    expect(plan.title).toBe('Login e autenticação');
    expect(plan.steps.map((s) => s.index)).toEqual([1, 2]);
    expect(plan.steps[0].effectSummary).toBe('Vou adicionar login e autenticação em loja.');
    expect(plan.steps[0].instruction).toContain('loja');
    expect(plan.steps.every((s) => s.limitsSummary)).toBe(true);
    expect(plan.planSummary).toContain('Não vou fazer commit nem push.');
  });
});

describe('parseRecipeUtterance', () => {
  it.each([
    ['Aplica a receita auth no projeto loja', 'auth', 'loja'],
    ['receita de testes', 'testes', null],
    ['usa a receita crud no dev-assistent.', 'crud', 'dev-assistent'],
    ['aplicar receita landing page', 'landing page', null],
  ])('“%s”', (text, query, project) => {
    expect(parseRecipeUtterance(text)).toEqual({ query, projectSlug: project });
  });

  it('ignora frases sem “receita”', () => {
    expect(parseRecipeUtterance('quero um app de tarefas')).toBeNull();
    expect(parseRecipeUtterance('revisa o projeto')).toBeNull();
  });
});
