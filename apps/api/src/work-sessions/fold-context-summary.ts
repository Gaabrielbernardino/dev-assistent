/** Teto do resumo acumulado da work session (heurística, sem LLM). */
export const CONTEXT_SUMMARY_MAX_CHARS = 4000;

/**
 * Acrescenta uma solicitação concluída ao resumo rolante da sessão.
 * Mantém bullets cronológicos; se passar do teto, remove os mais antigos.
 */
export function foldContextSummary(
  previous: string | null | undefined,
  utterance: string,
  agentSummary: string,
  maxChars = CONTEXT_SUMMARY_MAX_CHARS,
): string {
  const head = (utterance ?? '').trim() || '(sem texto)';
  const body = (agentSummary ?? '').trim() || '(sem resumo)';
  const bullet = `- Solicitação: ${truncateOneLine(head, 160)}\n  ${compactBody(body)}`;

  const prev = (previous ?? '').trim();
  const blocks = prev
    ? prev
        .split(/\n(?=- (?:Solicitação|Pedido):)/)
        .map((b) => b.trim())
        .filter(Boolean)
    : [];
  blocks.push(bullet);

  let merged = blocks.join('\n');
  while (merged.length > maxChars && blocks.length > 1) {
    blocks.shift();
    merged = blocks.join('\n');
  }

  if (merged.length > maxChars) {
    merged = `${merged.slice(0, maxChars - 1).trimEnd()}…`;
  }
  return merged;
}

function truncateOneLine(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  return `${one.slice(0, max - 1).trimEnd()}…`;
}

function compactBody(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 800);
}
