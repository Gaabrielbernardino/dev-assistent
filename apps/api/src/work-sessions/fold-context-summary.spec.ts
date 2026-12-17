import { describe, expect, it } from 'vitest';
import {
  CONTEXT_SUMMARY_MAX_CHARS,
  foldContextSummary,
} from './fold-context-summary.js';

describe('foldContextSummary', () => {
  it('cria o primeiro bullet a partir da solicitação', () => {
    const out = foldContextSummary(null, 'melhorar auth', 'Alterei login.ts');
    expect(out).toContain('Solicitação: melhorar auth');
    expect(out).toContain('Alterei login.ts');
  });

  it('acumula solicitações em ordem cronológica', () => {
    const first = foldContextSummary(null, 'passo 1', 'fez A');
    const second = foldContextSummary(first, 'passo 2', 'fez B');
    expect(second.indexOf('passo 1')).toBeLessThan(second.indexOf('passo 2'));
    expect(second).toContain('fez A');
    expect(second).toContain('fez B');
  });

  it('corta bullets antigos quando passa do teto', () => {
    let summary: string | null = null;
    for (let i = 0; i < 40; i += 1) {
      summary = foldContextSummary(
        summary,
        `solicitação ${i} ${'x'.repeat(80)}`,
        `resumo ${i} ${'y'.repeat(200)}`,
        600,
      );
    }
    expect(summary!.length).toBeLessThanOrEqual(600);
    expect(summary).toContain('solicitação 39');
    expect(summary).not.toContain('solicitação 0');
  });

  it('sinaliza o corte do corpo e não corta no meio de palavra', () => {
    const body = 'palavra '.repeat(400);
    const out = foldContextSummary(null, 'x', body);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/palav…$/);
  });

  it('preserva respostas de até 1500 caracteres sem cortar', () => {
    const body = 'a'.repeat(1500);
    const out = foldContextSummary(null, 'x', body);
    expect(out).toContain(body);
  });

  it('respeita o teto default', () => {
    const huge = foldContextSummary(
      null,
      'a'.repeat(5000),
      'b'.repeat(5000),
    );
    expect(huge.length).toBeLessThanOrEqual(CONTEXT_SUMMARY_MAX_CHARS);
  });
});
