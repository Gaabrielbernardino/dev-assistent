import { describe, expect, it } from 'vitest';
import {
  estimateQuotaResetAtMs,
  formatQuotaFailoverContext,
  isAgentAuthError,
  isAgentTimeoutError,
  isAntigravityThirdPartyQuota,
  isGeminiModelSelection,
  isProviderFailoverError,
  isQuotaLimitError,
} from './agent-quota.js';

describe('isQuotaLimitError', () => {
  it('detecta limite 5h do Claude Code', () => {
    expect(
      isQuotaLimitError(
        'Falha ao executar no Claude Code.',
        "Claude Code saiu com código 1. You've hit your 5-hour limit · resets 10pm (America/Sao_Paulo)",
      ),
    ).toBe(true);
  });

  it('detecta rate limit / 429 / cota PT', () => {
    expect(isQuotaLimitError(null, 'rate_limit exceeded')).toBe(true);
    expect(isQuotaLimitError('HTTP 429 Too Many Requests', null)).toBe(true);
    expect(isQuotaLimitError(null, 'Cota esgotada até 17h')).toBe(true);
  });

  it('detecta Third-party quota reached (Antigravity)', () => {
    expect(
      isQuotaLimitError(
        null,
        'Antigravity saiu com código 3. Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 27h46m6s.',
      ),
    ).toBe(true);
  });

  it('não marca falha comum como cota', () => {
    expect(
      isQuotaLimitError('Falha ao executar', 'TypeError: cannot read'),
    ).toBe(false);
    expect(isQuotaLimitError(null, null)).toBe(false);
  });
});

describe('isAgentAuthError / failover', () => {
  it('detecta Invalid Service Token do Cursor', () => {
    expect(
      isAgentAuthError(
        null,
        'Não foi possível iniciar o agente Cursor: Invalid Service Token',
      ),
    ).toBe(true);
    expect(
      isProviderFailoverError(
        null,
        'Não foi possível iniciar o agente Cursor: Invalid Service Token',
      ),
    ).toBe(true);
  });
});

describe('isAgentTimeoutError', () => {
  it('detecta print timeout parcial do Antigravity', () => {
    expect(
      isAgentTimeoutError(
        null,
        'Antigravity saiu com código 3. print timeout after 5m0s with the turn still in progress; the response is partial',
      ),
    ).toBe(true);
    expect(
      isProviderFailoverError(
        null,
        'print timeout after 5m0s with the turn still in progress',
      ),
    ).toBe(true);
  });
});

describe('isAntigravityThirdPartyQuota', () => {
  it('detecta third-party quota e solicitação de Gemini', () => {
    expect(
      isAntigravityThirdPartyQuota(
        null,
        'Antigravity saiu com código 3. Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 27h40m8s.',
      ),
    ).toBe(true);
    expect(isGeminiModelSelection('gemini-4-neon')).toBe(true);
    expect(isGeminiModelSelection('claude-opus-5-5-high')).toBe(false);
  });

  it('detecta o limite de uso third-party de 5h (mensagem real)', () => {
    const summary =
      'Antigravity saiu com código 3. 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h27m38s.';
    expect(isAntigravityThirdPartyQuota(null, summary)).toBe(true);
    expect(isQuotaLimitError(null, summary)).toBe(true);
  });

  it('não confunde cota comum com third-party', () => {
    expect(
      isAntigravityThirdPartyQuota(null, "You've hit your 5-hour limit"),
    ).toBe(false);
  });
});

describe('estimateQuotaResetAtMs', () => {
  it('usa resets 10pm no futuro', () => {
    const noon = new Date('2026-12-12T12:00:00').getTime();
    const reset = estimateQuotaResetAtMs('resets 10pm', noon);
    const d = new Date(reset);
    expect(d.getHours()).toBe(22);
  });

  it('usa Resets in 27h46m6s', () => {
    const now = Date.parse('2026-12-12T12:00:00');
    const reset = estimateQuotaResetAtMs('Resets in 27h46m6s.', now);
    expect(reset - now).toBeGreaterThan(27 * 3_600_000);
    expect(reset - now).toBeLessThan(28 * 3_600_000);
  });
});

describe('formatQuotaFailoverContext', () => {
  it('inclui solicitação, resumo, worktree e instrução de continuar', () => {
    const text = formatQuotaFailoverContext({
      orderId: 'abcdef12-xxxx',
      provider: 'claude-code',
      utterance: 'Implemente o P17',
      intent: 'implement',
      agentSummary: 'Alterei docs/loja.md',
      agentProgressPhase: 'Editando',
      agentProgressDetail: 'loja.md',
      worktreeFiles: [
        'modified: src/app/guard.tsx (+13/-1)',
        'modified: src/features/entitlements/api.ts (+48/-8)',
      ],
    });
    expect(text).toMatch(/claude-code/i);
    expect(text).toContain('Implemente o P17');
    expect(text).toContain('Alterei docs/loja.md');
    expect(text).toContain('src/app/guard.tsx');
    expect(text).toMatch(/Working tree já alterado/i);
    expect(text).toMatch(/NÃO recomece|não recomece/i);
    expect(text).toMatch(/git status/i);
  });
});
