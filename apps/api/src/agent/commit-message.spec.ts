import { describe, expect, it } from 'vitest';
import {
  extractExplicitCommitMessage,
  utteranceAsksCommit,
} from './commit-message.js';

describe('utteranceAsksCommit', () => {
  it('pede mensagem quando a intenção é commit', () => {
    expect(utteranceAsksCommit('commit')).toBe(true);
    expect(utteranceAsksCommit('push')).toBe(false);
    expect(utteranceAsksCommit('implement')).toBe(false);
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
