import { describe, expect, it } from 'vitest';
import { resolveCliLoginFromUtterance } from './cli-login.js';

describe('resolveCliLoginFromUtterance', () => {
  it('detecta codex login', () => {
    const req = resolveCliLoginFromUtterance(
      'Rode codex login para autenticar o Codex CLI',
    );
    expect(req?.target).toBe('codex');
    expect(req?.args).toEqual(['login']);
  });

  it('detecta claude auth', () => {
    const req = resolveCliLoginFromUtterance('autenticar o Claude Code');
    expect(req?.target).toBe('claude-code');
    expect(req?.args).toEqual(['auth', 'login']);
  });

  it('detecta antigravity', () => {
    const req = resolveCliLoginFromUtterance('fazer login no antigravity');
    expect(req?.target).toBe('antigravity');
    expect(req?.args).toEqual([]);
  });

  it('detecta cursor login', () => {
    const req = resolveCliLoginFromUtterance('login no Cursor');
    expect(req?.target).toBe('cursor');
    expect(req?.args).toEqual(['login']);
  });

  it('ignora solicitações sem login', () => {
    expect(resolveCliLoginFromUtterance('revise o layout')).toBeNull();
    expect(resolveCliLoginFromUtterance('rode os testes do codex')).toBeNull();
  });

  it('usa o agente ativo quando a solicitação é só login', () => {
    const req = resolveCliLoginFromUtterance('fazer login', 'claude-code');
    expect(req?.target).toBe('claude-code');
    expect(req?.args).toEqual(['auth', 'login']);
  });
});
