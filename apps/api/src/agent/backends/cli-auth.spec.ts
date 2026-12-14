import { describe, expect, it } from 'vitest';
import {
  parseAgyUsageAuthProbe,
  parseClaudeAuthStatus,
  parseCodexAuthProbe,
  parseCursorAgentAuthProbe,
} from './cli-auth.js';

describe('cli-auth', () => {
  it('detecta Claude sem login', () => {
    const probe = parseClaudeAuthStatus(
      JSON.stringify({
        loggedIn: false,
        authMethod: 'none',
        apiProvider: 'firstParty',
      }),
    );
    expect(probe.authenticated).toBe(false);
    expect(probe.detail).toMatch(/sem login/i);
  });

  it('detecta Claude logado', () => {
    const probe = parseClaudeAuthStatus(
      '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro"}',
    );
    expect(probe.authenticated).toBe(true);
    expect(probe.detail).toContain('claude.ai');
  });

  it('detecta Codex com auth chatgpt', () => {
    const probe = parseCodexAuthProbe(
      JSON.stringify({
        checks: {
          'auth.credentials': {
            status: 'ok',
            summary: 'auth is configured',
            details: { 'stored auth mode': 'chatgpt' },
          },
        },
      }),
    );
    expect(probe.authenticated).toBe(true);
  });

  it('marca Codex sem modo de auth como não autenticado', () => {
    const probe = parseCodexAuthProbe(
      JSON.stringify({
        checks: {
          'auth.credentials': {
            status: 'error',
            summary: 'not logged in',
            details: {},
          },
        },
      }),
    );
    expect(probe.authenticated).toBe(false);
  });

  it('detecta Antigravity sem login via usage', () => {
    const probe = parseAgyUsageAuthProbe(
      'Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.',
    );
    expect(probe.authenticated).toBe(false);
    expect(probe.detail).toMatch(/sem login/i);
  });

  it('detecta Antigravity logado via usage SUCCESS', () => {
    const probe = parseAgyUsageAuthProbe(
      JSON.stringify({
        status: 'SUCCESS',
        command: {
          name: 'usage',
          data: { groups: [{ name: 'Gemini Models', buckets: [] }] },
        },
      }),
    );
    expect(probe.authenticated).toBe(true);
  });

  it('detecta Cursor Agent logado', () => {
    const probe = parseCursorAgentAuthProbe(
      JSON.stringify({ loggedIn: true, email: 'dev@example.com' }),
    );
    expect(probe.authenticated).toBe(true);
    expect(probe.detail).toContain('dev@example.com');
  });

  it('detecta login textual do agent (Grok/Cursor)', () => {
    const probe = parseCursorAgentAuthProbe(
      '√ Logged in as gabriel@example.com',
    );
    expect(probe.authenticated).toBe(true);
    expect(probe.detail).toContain('gabriel@example.com');
  });

  it('detecta Cursor Agent sem login', () => {
    expect(parseCursorAgentAuthProbe('Not logged in').authenticated).toBe(
      false,
    );
    expect(
      parseCursorAgentAuthProbe('Error: Please log in first').authenticated,
    ).toBe(false);
  });

  it('não confunde “Logged in as” com “Not logged in”', () => {
    expect(
      parseCursorAgentAuthProbe(
        '√ Logged in as gabrielbernardino1998@gmail.com',
      ).authenticated,
    ).toBe(true);
  });
});
