/** Teto do texto parcial no progresso (evita inflar orders.json). */
export const ASSISTANT_TEXT_MAX = 100_000;

function clipAssistantText(text: string): string {
  if (text.length <= ASSISTANT_TEXT_MAX) return text;
  return text.slice(text.length - ASSISTANT_TEXT_MAX);
}

/**
 * Junta snapshots cumulativos (Claude/Cursor/Codex): se o novo texto
 * estende ou é prefixo do anterior, fica o maior; senão concatena.
 */
export function mergeAssistantText(
  previous: string | null | undefined,
  incoming: string | null | undefined,
): string | null {
  const prev = previous?.trimEnd() ?? '';
  const next = (incoming ?? '').trim();
  if (!next) return prev || null;
  if (!prev) return clipAssistantText(next);
  if (next.startsWith(prev) || prev.startsWith(next)) {
    return clipAssistantText(next.length >= prev.length ? next : prev);
  }
  if (prev.includes(next)) return clipAssistantText(prev);
  return clipAssistantText(`${prev}\n\n${next}`);
}

/** Deltas verdadeiros (ex.: Antigravity `text_delta`). */
export function appendAssistantDelta(
  previous: string | null | undefined,
  delta: string | null | undefined,
): string | null {
  const chunk = delta ?? '';
  if (!chunk) return previous || null;
  return clipAssistantText(`${previous ?? ''}${chunk}`);
}
