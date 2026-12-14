import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type SpawnableCli = {
  command: string;
  args: string[];
};

function isElectronBinary(command: string): boolean {
  try {
    return (
      path.normalize(command).toLowerCase() ===
      path.normalize(process.execPath).toLowerCase()
    );
  } catch {
    return false;
  }
}

/**
 * Env para spawn: se o comando for o Electron (API packaged), força Node.
 * Overlay com `undefined` remove a chave (não reinsere do process.env).
 */
export function envForSpawnable(
  spawnable: SpawnableCli,
  base?: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...base };
  if (base) {
    for (const [key, value] of Object.entries(base)) {
      if (value === undefined) delete env[key];
    }
  }
  if (isElectronBinary(spawnable.command)) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }
  return env;
}

/** Prefere node.exe real — Electron+ELECTRON_RUN_AS_NODE pode piscar console no Win. */
function resolveSystemNode(): string {
  const fromEnv = process.env.NODE_BINARY?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const looksLikeElectron =
    Boolean(process.versions.electron) ||
    Boolean(process.env.ELECTRON_RUN_AS_NODE) ||
    /electron|dev assistant/i.test(process.execPath);

  if (!looksLikeElectron) {
    return process.execPath;
  }

  const pathValue = process.env.Path || process.env.PATH || '';
  for (const dir of pathValue.split(path.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const candidate = path.join(trimmed, 'node.exe');
    if (
      existsSync(candidate) &&
      !/electron/i.test(candidate) &&
      candidate.toLowerCase() !== path.normalize(process.execPath).toLowerCase()
    ) {
      return candidate;
    }
  }

  for (const candidate of [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
    path.join(
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
      'nodejs',
      'node.exe',
    ),
  ]) {
    if (existsSync(candidate)) return candidate;
  }

  // Último recurso: Electron como Node (com ELECTRON_RUN_AS_NODE no env do spawn).
  return process.execPath;
}

function nodeRunnerForScript(scriptPath: string, args: string[]): SpawnableCli {
  return { command: resolveSystemNode(), args: [scriptPath, ...args] };
}

/**
 * Lê shim npm (.cmd) e resolve para .exe / .js real — evita `cmd.exe` (flash de console).
 */
export function resolveNpmCmdShim(
  cmdPath: string,
  args: string[],
): SpawnableCli | null {
  if (!existsSync(cmdPath)) return null;
  let text = '';
  try {
    text = readFileSync(cmdPath, 'utf8');
  } catch {
    return null;
  }
  const dir = path.dirname(path.resolve(cmdPath));

  // Shims npm oficiais usam %~dp0; outros usam %dp0%.
  const exeRel =
    text.match(/"%dp0%[\\/]([^"\r\n]+?\.exe)"/i)?.[1] ||
    text.match(/'%dp0%[\\/]([^'\r\n]+?\.exe)'/i)?.[1] ||
    text.match(/"%~dp0[\\/]([^"\r\n]+?\.exe)"/i)?.[1] ||
    text.match(/'%~dp0[\\/]([^'\r\n]+?\.exe)'/i)?.[1];
  if (exeRel) {
    const full = path.resolve(dir, exeRel.replace(/\//g, path.sep));
    if (existsSync(full)) return { command: full, args };
  }

  const jsRel =
    text.match(/"%dp0%[\\/]([^"\r\n]+?\.js)"/i)?.[1] ||
    text.match(/'%dp0%[\\/]([^'\r\n]+?\.js)'/i)?.[1] ||
    text.match(/"%~dp0[\\/]([^"\r\n]+?\.js)"/i)?.[1] ||
    text.match(/'%~dp0[\\/]([^'\r\n]+?\.js)'/i)?.[1];
  if (jsRel) {
    const full = path.resolve(dir, jsRel.replace(/\//g, path.sep));
    if (existsSync(full)) return nodeRunnerForScript(full, args);
  }

  // Fallback: node_modules/<bin>/bin/*-cli.js ao lado do .cmd (npm, npx, …).
  const base = path.basename(cmdPath).replace(/\.(cmd|bat)$/i, '').toLowerCase();
  const knownCliJs: Record<string, string[]> = {
    npm: [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')],
    npx: [path.join(dir, 'node_modules', 'npm', 'bin', 'npx-cli.js')],
    corepack: [path.join(dir, 'node_modules', 'corepack', 'dist', 'corepack.js')],
  };
  for (const candidate of knownCliJs[base] ?? []) {
    if (existsSync(candidate)) return nodeRunnerForScript(candidate, args);
  }

  return null;
}

/**
 * No Windows, `spawn(shell:false)` não roda shims npm:
 * - `codex` (script sh) → ENOENT
 * - `codex.cmd` → EINVAL (Node 20+)
 * - `codex.ps1` → não é Win32
 *
 * Resolve para o binário real (.exe / node + .js). Nunca usa cmd.exe visível.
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
    return nodeRunnerForScript(normalized, args);
  }

  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    const fromShim = resolveNpmCmdShim(normalized, args);
    if (fromShim) return fromShim;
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
    return nodeRunnerForScript(candidate, args);
  }

  // Sem cmd.exe: devolve o caminho e deixa o caller falhar com mensagem clara.
  return { command: normalized, args };
}

/**
 * Em `where.exe`, prefira .exe; .cmd só se for o único caminho útil
 * (depois `toSpawnableCli` resolve o alvo real).
 */
export function preferWindowsExecutable(paths: string[]): string | null {
  const cleaned = paths.map((item) => item.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  const exe = cleaned.find((item) => /\.exe$/i.test(item));
  if (exe) return exe;
  const cmd = cleaned.find((item) => /\.cmd$/i.test(item));
  if (cmd) return cmd;
  return cleaned[0] || null;
}
