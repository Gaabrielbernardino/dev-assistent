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

  it('resposta longa mantém início e fim e sinaliza o corte com […]', () => {
    const body = `INICIO ${'meio '.repeat(500)}CONCLUSAO final`;
    const out = foldContextSummary(null, 'x', body);
    expect(out).toContain('INICIO');
    expect(out).toContain('CONCLUSAO final');
    expect(out).toContain('[…]');
  });

  it('remove o bloco followups da resposta', () => {
    const body = 'Feito.\n```followups\n[{"label":"x"}]\n```';
    const out = foldContextSummary(null, 'x', body);
    expect(out).toContain('Feito.');
    expect(out).not.toContain('followups');
  });

  it('encurta respostas antigas antes de descartar o bloco', () => {
    let summary: string | null = null;
    for (let i = 0; i < 5; i += 1) {
      summary = foldContextSummary(
        summary,
        `pedido ${i}`,
        `início ${i} ${'z '.repeat(700)} fim ${i}`,
        4000,
      );
    }
    expect(summary!.length).toBeLessThanOrEqual(4000);
    expect(summary).toContain('pedido 0');
    expect(summary).toContain('fim 4');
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
