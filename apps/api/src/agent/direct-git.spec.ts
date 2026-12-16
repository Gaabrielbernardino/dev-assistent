import { describe, expect, it } from 'vitest';
import {
  extractExplicitCommitMessage,
  resolveDirectGitPlan,
} from './direct-git.js';

describe('resolveDirectGitPlan', () => {
  it('detecta commit + subir/subas', () => {
    expect(
      resolveDirectGitPlan('commit', 'commita e subas as ultimas alterações'),
    ).toEqual({ kind: 'workflow', commit: true, push: true });
  });

  it('detecta só push', () => {
    expect(resolveDirectGitPlan('push', 'faz push')).toEqual({
      kind: 'workflow',
      commit: false,
      push: true,
    });
  });

  it('ignora force push (fica com o agente)', () => {
    expect(
      resolveDirectGitPlan('push', 'force push na main'),
    ).toBeNull();
  });

  it('ignora solicitações que não são git', () => {
    expect(
      resolveDirectGitPlan('implement', 'adicione um botão'),
    ).toBeNull();
  });

  it('ignora limites “não faça commit/push” de passos de plano', () => {
    expect(
      resolveDirectGitPlan(
        'implement',
        'Passo 1/12 — Builder Brief. Etapa da metodologia. Não faça commit, push, merge nem deploy. Faça só este passo.',
      ),
    ).toBeNull();
    expect(
      resolveDirectGitPlan(
        'implement',
        'Implemente a landing. Não vou fazer commit, push nem merge.',
      ),
    ).toBeNull();
  });

  it('roda git add localmente', () => {
    expect(resolveDirectGitPlan(null, 'git add')).toEqual({
      kind: 'command',
      argv: ['add', '-A'],
      label: 'git add -A',
    });
    expect(resolveDirectGitPlan(null, 'git add -A')).toEqual({
      kind: 'command',
      argv: ['add', '-A'],
      label: 'git add -A',
    });
    expect(resolveDirectGitPlan(null, 'adiciona tudo ao stage')).toEqual({
      kind: 'command',
      argv: ['add', '-A'],
      label: 'git add -A',
    });
  });

  it('git commit -m/-am entra no fluxo de commit (com mensagem na confirmação)', () => {
    expect(
      resolveDirectGitPlan('commit', 'git commit -am fix: add chat'),
    ).toEqual({ kind: 'workflow', commit: true, push: false });
    expect(resolveDirectGitPlan(null, 'git commit -m "feat: x"')).toEqual({
      kind: 'workflow',
      commit: true,
      push: false,
    });
    // --amend continua comando git literal
    expect(resolveDirectGitPlan(null, 'git commit --amend')?.kind).toBe(
      'command',
    );
  });

  it('roda git status / diff / pull locais', () => {
    expect(resolveDirectGitPlan(null, 'git status')?.kind).toBe('command');
    expect(resolveDirectGitPlan(null, 'git diff')).toEqual({
      kind: 'command',
      argv: ['diff'],
      label: 'git diff',
    });
    expect(resolveDirectGitPlan(null, 'faz git pull')).toEqual({
      kind: 'command',
      argv: ['pull'],
      label: 'git pull',
    });
  });
});

describe('extractExplicitCommitMessage', () => {
  it('lê mensagem: …', () => {
    expect(
      extractExplicitCommitMessage(
        'faça commit no projeto x mensagem: feat: popup nativo',
      ),
    ).toBe('feat: popup nativo');
  });

  it('lê aspas após commit', () => {
    expect(
      extractExplicitCommitMessage('commit "fix: confirmação de ações"'),
    ).toBe('fix: confirmação de ações');
  });

  it('lê git commit -am sem aspas e -m com aspas', () => {
    expect(
      extractExplicitCommitMessage('git commit -am fix: add chat'),
    ).toBe('fix: add chat');
    expect(
      extractExplicitCommitMessage('git commit -m "feat: x y"'),
    ).toBe('feat: x y');
  });

  it('retorna null sem mensagem explícita', () => {
    expect(extractExplicitCommitMessage('faça commit e push')).toBeNull();
  });
});
