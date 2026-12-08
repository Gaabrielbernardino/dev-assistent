import { describe, expect, it } from 'vitest';
import {
  extractExplicitCommitMessage,
  resolveDirectGitPlan,
} from './direct-git.js';

describe('resolveDirectGitPlan', () => {
  it('detecta commit + subir/subas', () => {
    expect(
      resolveDirectGitPlan('commit', 'commita e subas as ultimas alterações'),
    ).toEqual({ commit: true, push: true });
  });

  it('detecta só push', () => {
    expect(resolveDirectGitPlan('push', 'faz push')).toEqual({
      commit: false,
      push: true,
    });
  });

  it('ignora force push (fica com o agente)', () => {
    expect(
      resolveDirectGitPlan('push', 'force push na main'),
    ).toBeNull();
  });

  it('ignora pedidos que não são git', () => {
    expect(
      resolveDirectGitPlan('implement', 'adicione um botão'),
    ).toBeNull();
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

  it('retorna null sem mensagem explícita', () => {
    expect(extractExplicitCommitMessage('faça commit e push')).toBeNull();
  });
});
