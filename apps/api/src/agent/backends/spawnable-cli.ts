import { existsSync } from 'node:fs';
import path from 'node:path';

export type SpawnableCli = {
  command: string;
  args: string[];
};

/**
 * No Windows, `spawn(shell:false)` não roda shims npm:
 * - `codex` (script sh) → ENOENT
 * - `codex.cmd` → EINVAL (Node 20+)
 * - `codex.ps1` → não é Win32
 *
 * Resolve para o binário real (.exe / node + .js).
 */
export function toSpawnableCli(
  resolvedPath: string,
  args: string[],
): SpawnableCli {
  if (process.platform !== 'win32') {
    return { command: resolvedPath, args };
  }

  const normalized = path.resolve(resolvedPath);
  const lower = normalized.toLowerCase();

  if (lower.endsWith('.exe')) {
    return { command: normalized, args };
  }

  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { command: process.execPath, args: [normalized, ...args] };
  }

  const base = path
    .basename(normalized)
    .replace(/\.(cmd|ps1|bat)$/i, '')
    .toLowerCase();
  const dir = path.dirname(normalized);

  const npmJs: Record<string, string[]> = {
    codex: [
      path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'),
    ],
    claude: [
      path.join(
        dir,
        'node_modules',
        '@anthropic-ai',
        'claude-code',
        'bin',
        'claude.exe',
      ),
      path.join(
        dir,
        'node_modules',
        '@anthropic-ai',
        'claude-code',
        'cli.js',
      ),
    ],
  };

  for (const candidate of npmJs[base] ?? []) {
    if (!existsSync(candidate)) continue;
    if (candidate.toLowerCase().endsWith('.exe')) {
      return { command: candidate, args };
    }
    return { command: process.execPath, args: [candidate, ...args] };
  }

  // Último recurso: cmd.exe /c — só para .cmd sem node_modules ao lado.
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    return {
      command: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', normalized, ...args],
    };
  }

  return { command: normalized, args };
}

/** Em `where.exe`, prefira .cmd/.exe ao shim sem extensão. */
export function preferWindowsExecutable(paths: string[]): string | null {
  const cleaned = paths.map((item) => item.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  const ranked = cleaned.find((item) => /\.(cmd|exe)$/i.test(item));
  return ranked || cleaned[0] || null;
}
