export type CopyPatternAsk = {
  sourceProjectSlug: string;
  targetProjectSlug: string;
  patternHint: string;
};

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const SLUG = '([a-z0-9][a-z0-9._-]*)';

/**
 * “Faz no projeto loja o mesmo padrão de confirmação que tem no dev-assistent”
 * “Copia o padrão de auth do projeto A para o B”
 */
export function parseCopyPatternUtterance(utterance: string): CopyPatternAsk | null {
  const text = normalize(utterance);

  const same = new RegExp(
    `(?:faz|faca|fazer|aplica|aplique|reproduz|reproduza|copia|copie|copiar)\\s+` +
      `(?:no|na|em)\\s+(?:projeto\\s+)?${SLUG}\\s+` +
      `(?:o\\s+)?(?:mesmo\\s+)?padrao\\s+(?:de\\s+)?(.+?)\\s+` +
      `(?:que\\s+(?:tem|existe)\\s+)?(?:no|na|em|do|da)\\s+(?:projeto\\s+)?${SLUG}`,
  ).exec(text);
  if (same) {
    return {
      targetProjectSlug: same[1],
      patternHint: same[2].trim(),
      sourceProjectSlug: same[3],
    };
  }

  const copy = new RegExp(
    `(?:copia|copie|copiar)\\s+(?:o\\s+)?padrao\\s+(?:de\\s+)?(.+?)\\s+` +
      `(?:do|da|no|na|em)\\s+(?:projeto\\s+)?${SLUG}\\s+` +
      `(?:para|pro|projeto)\\s+(?:o\\s+|a\\s+|projeto\\s+)?${SLUG}`,
  ).exec(text);
  if (copy) {
    return {
      patternHint: copy[1].trim(),
      sourceProjectSlug: copy[2],
      targetProjectSlug: copy[3],
    };
  }

  return null;
}

export function describeCopyPattern(ask: CopyPatternAsk): {
  effectSummary: string;
  limitsSummary: string;
  utterance: string;
} {
  const hint = ask.patternHint || 'o padrão solicitação';
  return {
    effectSummary: `Vou ler o padrão de ${hint} em ${ask.sourceProjectSlug} e propor o equivalente só em ${ask.targetProjectSlug}.`,
    limitsSummary: `Não altero ${ask.sourceProjectSlug}. Em ${ask.targetProjectSlug}: mudanças sob confirmação se forem de alto impacto. Sem push.`,
    utterance: `Copiar padrão “${hint}” de ${ask.sourceProjectSlug} para ${ask.targetProjectSlug}`,
  };
}
