import { describe, expect, it } from 'vitest';
import {
  CONTEXT_SUMMARY_MAX_CHARS,
  foldContextSummary,
} from './fold-context-summary.js';

describe('foldContextSummary', () => {
  it('cria o primeiro bullet a partir do pedido', () => {
    const out = foldContextSummary(null, 'melhorar auth', 'Alterei login.ts');
    expect(out).toContain('Pedido: melhorar auth');
    expect(out).toContain('Alterei login.ts');
  });

  it('acumula pedidos em ordem cronológica', () => {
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
        `pedido ${i} ${'x'.repeat(80)}`,
        `resumo ${i} ${'y'.repeat(200)}`,
        600,
      );
    }
    expect(summary!.length).toBeLessThanOrEqual(600);
    expect(summary).toContain('pedido 39');
    expect(summary).not.toContain('pedido 0');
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
