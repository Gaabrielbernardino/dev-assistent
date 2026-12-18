/** Teto do resumo acumulado da work session (heurística, sem LLM). */
export const CONTEXT_SUMMARY_MAX_CHARS = 8000;

/** Teto da resposta mais recente dentro do resumo. */
const BODY_MAX_CHARS = 1600;

/** Teto de uma resposta antiga quando o resumo aperta (antes de descartar o bloco). */
const OLD_BODY_MAX_CHARS = 400;

/** Teto do pedido do usuário no cabeçalho do bullet. */
const HEAD_MAX_CHARS = 240;

const ELLIPSIS_MARK = ' […] ';

/**
 * Acrescenta uma solicitação concluída ao resumo rolante da sessão.
 * Mantém bullets cronológicos. Se passar do teto, primeiro encurta as respostas
 * mais antigas (preservando início e fim) e só então descarta blocos inteiros.
 */
export function foldContextSummary(
  previous: string | null | undefined,
  utterance: string,
  agentSummary: string,
  maxChars = CONTEXT_SUMMARY_MAX_CHARS,
): string {
  const head = (utterance ?? '').trim() || '(sem texto)';
  const body = stripNoise((agentSummary ?? '').trim()) || '(sem resumo)';
  const bullet = `- Solicitação: ${truncateOneLine(head, HEAD_MAX_CHARS)}\n  ${compactText(body, BODY_MAX_CHARS)}`;

  const prev = (previous ?? '').trim();
  const blocks = prev
    ? prev
        .split(/\n(?=- (?:Solicitação|Pedido):)/)
        .map((b) => b.trim())
        .filter(Boolean)
    : [];
  blocks.push(bullet);

  const total = () => blocks.join('\n').length;

  // 1) Encurta respostas antigas (da mais velha para a mais nova), poupando a última.
  for (let i = 0; i < blocks.length - 1 && total() > maxChars; i += 1) {
    blocks[i] = shrinkBlock(blocks[i], OLD_BODY_MAX_CHARS);
  }
  // 2) Ainda não coube: descarta os mais antigos.
  while (total() > maxChars && blocks.length > 1) {
    blocks.shift();
  }

  let merged = blocks.join('\n');
  if (merged.length > maxChars) {
    merged = `${merged.slice(0, maxChars - 1).trimEnd()}…`;
  }
  return merged;
}

/** Remove ruído que não ajuda a continuidade (ex.: bloco de followups da mesa). */
function stripNoise(text: string): string {
  return text.replace(/```followups[\s\S]*?```/g, '').trim();
}

function truncateOneLine(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  return `${one.slice(0, max - 1).trimEnd()}…`;
}

function shrinkBlock(block: string, bodyMax: number): string {
  const nl = block.indexOf('\n');
  if (nl < 0) return block;
  const header = block.slice(0, nl);
  const body = block.slice(nl + 1).trim();
  return `${header}\n  ${compactText(body, bodyMax)}`;
}

/**
 * Achata em uma linha; se passar de `max`, mantém o início (contexto) e o fim
 * (conclusão / próximos passos) com `[…]` no meio, em fronteira de palavra.
 */
function compactText(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;

  const budget = Math.max(max - ELLIPSIS_MARK.length, 2);
  const headLen = Math.ceil(budget * 0.6);
  const tailLen = budget - headLen;

  let headPart = one.slice(0, headLen);
  const headSpace = headPart.lastIndexOf(' ');
  if (headSpace > headLen * 0.7) headPart = headPart.slice(0, headSpace);

  let tailPart = one.slice(one.length - tailLen);
  const tailSpace = tailPart.indexOf(' ');
  if (tailSpace >= 0 && tailSpace < tailLen * 0.3) {
    tailPart = tailPart.slice(tailSpace + 1);
  }

  return `${headPart.trimEnd()}${ELLIPSIS_MARK}${tailPart.trimStart()}`;
}
