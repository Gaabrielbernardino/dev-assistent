import { describe, expect, it } from 'vitest';
import {
  extractHttpUrls,
  isCompleteAuthUrl,
  isOauthCallbackUrl,
  looksLikeInteractiveLogin,
  pickUserActionUrls,
} from './open-user-action.js';

const FULL_AUTH =
  'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&code_challenge=abc&code_challenge_method=S256&state=xyz&scope=openid';

const CALLBACK =
  'http://127.0.0.1:1455/auth/callback?code=ac.1.AACp7sTL&scope=openid&state=xyz';

describe('open-user-action', () => {
  it('extrai URL com escapes JSON preservando &', () => {
    const text =
      'https://auth.openai.com/oauth/authorize?response_type=code\\u0026client_id=app\\u0026redirect_uri=http';
    const url = extractHttpUrls(text)[0]!;
    expect(url).toContain('client_id=app');
    expect(url).toContain('&');
    expect(url).not.toContain('\\u0026');
  });

  it('rejeita authorize incompleto e callback local', () => {
    expect(
      isCompleteAuthUrl('https://auth.openai.com/oauth/authorize'),
    ).toBe(false);
    expect(isCompleteAuthUrl(FULL_AUTH)).toBe(true);
    expect(isOauthCallbackUrl(CALLBACK)).toBe(true);
    expect(isCompleteAuthUrl(CALLBACK)).toBe(false);
  });

  it('aceita authorize opaco do Claude Code', () => {
    const claude =
      'https://claude.ai/oauth/authorize?z--8yFqASeBqDhX2CKsCPN_nd_ddGZJ21V1-RmBgVC6EE';
    expect(isCompleteAuthUrl(claude)).toBe(true);
    expect(pickUserActionUrls(`Opening browser\n${claude}`)).toEqual([claude]);
  });

  it('abre só authorize https — nunca localhost/callback', () => {
    const text = `
      http://localhost:1455
      ${CALLBACK}
      ${FULL_AUTH}
    `;
    expect(pickUserActionUrls(text)).toEqual([FULL_AUTH]);
  });

  it('detecta comandos de login', () => {
    expect(looksLikeInteractiveLogin('codex login')).toBe(true);
    expect(looksLikeInteractiveLogin('claude')).toBe(false);
    expect(looksLikeInteractiveLogin('npm test')).toBe(false);
  });
});
