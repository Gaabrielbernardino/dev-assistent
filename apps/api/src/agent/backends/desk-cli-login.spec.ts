import { describe, expect, it } from 'vitest';
import {
  getDeskLoginStatus,
  submitDeskCliLoginCode,
} from './desk-cli-login.js';

describe('desk-cli-login auth code', () => {
  it('recusa código sem login ativo', () => {
    expect(() => submitDeskCliLoginCode('claude-code', 'abc')).toThrow(
      /nenhum login/i,
    );
  });

  it('recusa código vazio', () => {
    expect(() => submitDeskCliLoginCode('claude-code', '   ')).toThrow(
      /cole o código/i,
    );
  });

  it('status idle não pede código', () => {
    const status = getDeskLoginStatus('claude-code');
    expect(status.phase).toBe('idle');
    expect(status.needsAuthCode).toBe(false);
  });
});
