import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Orçamento total dos docs de política injetados no prompt. */
export const PROJECT_POLICY_MAX_CHARS = 8000;

/** Caminhos relativos preferidos (ordem = prioridade). */
export const PROJECT_POLICY_PATHS = [
  'AGENTS.md',
  'CLAUDE.md',
  'docs/projeto/PROJETO.md',
  'PROJETO.md',
] as const;

/**
 * Lê regras/memória estável do repo alvo (como AGENTS.md na sessão Cursor).
 * Heurística: concatena o que couber no orçamento; ignora arquivos ausentes.
 */
export async function loadProjectPolicy(
  localPath: string,
  maxChars = PROJECT_POLICY_MAX_CHARS,
): Promise<string | null> {
  const root = localPath?.trim();
  if (!root) return null;

  const parts: string[] = [];
  let used = 0;

  for (const rel of PROJECT_POLICY_PATHS) {
    if (used >= maxChars) break;
    const abs = path.join(root, rel);
    let raw: string;
    try {
      raw = await readFile(abs, 'utf8');
    } catch {
      continue;
    }
    const text = raw.trim();
    if (!text) continue;

    const header = `### ${rel}\n`;
    const room = maxChars - used - header.length;
    if (room <= 80) break;

    const body =
      text.length <= room
        ? text
        : `${text.slice(0, room - 1).trimEnd()}…`;
    parts.push(`${header}${body}`);
    used += header.length + body.length + 2;
  }

  if (parts.length === 0) return null;
  return parts.join('\n\n');
}
