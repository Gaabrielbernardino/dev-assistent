import { describe, expect, it } from 'vitest';
import { describeCopyPattern, parseCopyPatternUtterance } from './copy-pattern.js';

describe('copy-pattern', () => {
  it('reconhece “faz no projeto B o mesmo padrão … no A”', () => {
    const ask = parseCopyPatternUtterance(
      'Faz no projeto loja o mesmo padrão de confirmação que tem no dev-assistent',
    );
    expect(ask).toEqual({
      targetProjectSlug: 'loja',
      patternHint: 'confirmacao',
      sourceProjectSlug: 'dev-assistent',
    });
  });

  it('reconhece “copia o padrão de X do A para B”', () => {
    const ask = parseCopyPatternUtterance(
      'Copia o padrão de auth do projeto alpha para o beta',
    );
    expect(ask).toEqual({
      patternHint: 'auth',
      sourceProjectSlug: 'alpha',
      targetProjectSlug: 'beta',
    });
  });

  it('describeCopyPattern deixa fonte read-only', () => {
    const text = describeCopyPattern({
      sourceProjectSlug: 'a',
      targetProjectSlug: 'b',
      patternHint: 'gates',
    });
    expect(text.effectSummary).toMatch(/só em b/);
    expect(text.limitsSummary).toMatch(/Não altero a/);
    expect(text.limitsSummary).toMatch(/Sem push/);
  });
});
