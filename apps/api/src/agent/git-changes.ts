import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

/** Teto de arquivos devolvidos para a UI (o total real vem em `total`). */
export const MAX_CHANGED_FILES = 500;
/** Teto do patch de um arquivo enviado para a UI (arquivo completo com -U alto). */
export const MAX_FILE_DIFF_BYTES = 1024 * 1024;
/**
 * Arquivos ignorados (ex.: `.env`) entram no snapshot só até este tamanho —
 * evita engolir binários grandes; pastas ignoradas (`node_modules/`) ficam de fora.
 */
export const MAX_IGNORED_SNAPSHOT_BYTES = 2 * 1024 * 1024;
/** Quantos paths por `git add -f` (limite de argv no Windows). */
const IGNORED_ADD_BATCH = 40;

export type ChangedFileStatus =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type-changed';

export type ChangedFile = {
  path: string;
  /** Caminho anterior quando renomeado/copiado. */
  oldPath: string | null;
  status: ChangedFileStatus;
  /** null para binários. */
  additions: number | null;
  deletions: number | null;
};

export type FileDiff = {
  path: string;
  patch: string;
  truncated: boolean;
  binary: boolean;
};

async function git(
  cwd: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<{ stdout: string; code: number; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      {
        cwd,
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
        env: env ? { ...process.env, ...env } : process.env,
      },
    );
    return { stdout, stderr, code: 0 };
  } catch (error) {
    const err = error as { code?: number; stdout?: string; stderr?: string };
    return {
      stdout: String(err.stdout ?? ''),
      stderr: String(err.stderr ?? ''),
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

/**
 * Arquivos ignorados individuais (fora de pastas ignoradas em massa).
 * `git status --ignored` lista `!! .env` e `!! node_modules/` — só os arquivos
 * entram no snapshot (senão o painel da solicitação some mudanças em `.env`).
 */
async function listIgnoredFilePaths(cwd: string): Promise<string[]> {
  const result = await git(cwd, [
    'status',
    '--porcelain=v1',
    '-z',
    '--ignored',
    '--untracked-files=normal',
  ]);
  if (result.code !== 0) return [];

  const paths: string[] = [];
  for (const token of result.stdout.split('\0')) {
    if (!token.startsWith('!! ')) continue;
    const filePath = token.slice(3);
    // Pastas ignoradas terminam com `/` (node_modules/, dist/, …).
    if (!filePath || filePath.endsWith('/')) continue;
    paths.push(filePath);
  }
  return paths;
}

async function filterIgnoredForSnapshot(
  cwd: string,
  paths: string[],
): Promise<string[]> {
  const kept: string[] = [];
  for (const filePath of paths) {
    try {
      const info = await stat(path.join(cwd, filePath));
      if (!info.isFile()) continue;
      if (info.size > MAX_IGNORED_SNAPSHOT_BYTES) continue;
      kept.push(filePath);
    } catch {
      // sumiu entre o status e o stat — ignora
    }
  }
  return kept;
}

/**
 * Árvore git do working tree atual (tracked + untracked + arquivos ignorados
 * individuais, ex. `.env`) SEM tocar no index real: usa um index temporário
 * semeado com o index do repositório. Pastas ignoradas em massa ficam de fora.
 */
export async function captureWorktreeTree(
  cwd: string,
): Promise<string | null> {
  if (!(await isGitRepo(cwd))) return null;

  const indexPath = await git(cwd, ['rev-parse', '--git-path', 'index']);
  const tmpIndex = path.join(
    os.tmpdir(),
    `dev-assistent-index-${randomUUID()}`,
  );
  try {
    if (indexPath.code === 0 && indexPath.stdout.trim()) {
      const real = path.resolve(cwd, indexPath.stdout.trim());
      // Copiar o index reaproveita o cache de stat (add -A fica rápido).
      await copyFile(real, tmpIndex).catch(() => undefined);
    }
    const env = { GIT_INDEX_FILE: tmpIndex };
    const add = await git(cwd, ['add', '-A'], env);
    if (add.code !== 0) return null;

    const ignored = await filterIgnoredForSnapshot(
      cwd,
      await listIgnoredFilePaths(cwd),
    );
    for (let i = 0; i < ignored.length; i += IGNORED_ADD_BATCH) {
      const batch = ignored.slice(i, i + IGNORED_ADD_BATCH);
      const forced = await git(cwd, ['add', '-f', '--', ...batch], env);
      if (forced.code !== 0) {
        // Um path problemático não deve derrubar o snapshot inteiro.
        continue;
      }
    }

    const tree = await git(cwd, ['write-tree'], env);
    const sha = tree.stdout.trim();
    return tree.code === 0 && sha ? sha : null;
  } finally {
    await rm(tmpIndex, { force: true }).catch(() => undefined);
  }
}

function statusFromLetter(letter: string): ChangedFileStatus {
  switch (letter[0]) {
    case 'A':
      return 'added';
    case 'D':
      return 'deleted';
    case 'R':
      return 'renamed';
    case 'C':
      return 'copied';
    case 'T':
      return 'type-changed';
    default:
      return 'modified';
  }
}

/** Lista arquivos que mudaram entre dois tree-ish (`from` → `to`). */
export async function listChangedFilesBetween(
  cwd: string,
  from: string,
  to: string,
): Promise<ChangedFile[]> {
  const [nameStatus, numstat] = await Promise.all([
    git(cwd, ['diff', '--name-status', '-z', '-M', from, to]),
    git(cwd, ['diff', '--numstat', '-z', '-M', from, to]),
  ]);
  if (nameStatus.code !== 0) {
    throw new Error(
      nameStatus.stderr.trim() || 'git diff falhou ao listar arquivos',
    );
  }

  const files: ChangedFile[] = [];
  const tokens = nameStatus.stdout.split('\0');
  for (let i = 0; i < tokens.length; ) {
    const letter = tokens[i++];
    if (!letter) continue;
    const status = statusFromLetter(letter);
    if (status === 'renamed' || status === 'copied') {
      const oldPath = tokens[i++] ?? '';
      const newPath = tokens[i++] ?? '';
      files.push({
        path: newPath,
        oldPath,
        status,
        additions: null,
        deletions: null,
      });
    } else {
      files.push({
        path: tokens[i++] ?? '',
        oldPath: null,
        status,
        additions: null,
        deletions: null,
      });
    }
  }

  // numstat -z: "add\tdel\tpath\0" ou, em rename, "add\tdel\t\0old\0new\0".
  const stats = new Map<string, { add: number | null; del: number | null }>();
  const parts = numstat.stdout.split('\0');
  for (let i = 0; i < parts.length; ) {
    const head = parts[i++];
    if (!head) continue;
    const [addRaw, delRaw, inlinePath] = head.split('\t');
    let filePath = inlinePath ?? '';
    if (!filePath) {
      i++; // old path
      filePath = parts[i++] ?? '';
    }
    const add = addRaw === '-' ? null : Number.parseInt(addRaw ?? '', 10);
    const del = delRaw === '-' ? null : Number.parseInt(delRaw ?? '', 10);
    stats.set(filePath, {
      add: Number.isFinite(add) ? add : null,
      del: Number.isFinite(del) ? del : null,
    });
  }

  for (const file of files) {
    const stat = stats.get(file.path);
    if (stat) {
      file.additions = stat.add;
      file.deletions = stat.del;
    }
  }

  return files
    .filter((file) => file.path)
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Patch unificado do arquivo inteiro entre `from` e `to`
 * (`-U` alto = contexto completo, não só o hunk alterado).
 */
export async function diffFileBetween(
  cwd: string,
  from: string,
  to: string,
  filePath: string,
  oldPath?: string | null,
): Promise<FileDiff> {
  const paths = oldPath && oldPath !== filePath ? [oldPath, filePath] : [filePath];
  // Contexto enorme para a UI mostrar o arquivo completo com +/- nas mudanças.
  const result = await git(cwd, [
    'diff',
    '-M',
    '--no-color',
    '-U1000000',
    from,
    to,
    '--',
    ...paths,
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || 'git diff falhou');
  }
  const raw = result.stdout;
  const truncated = Buffer.byteLength(raw, 'utf8') > MAX_FILE_DIFF_BYTES;
  const patch = truncated
    ? Buffer.from(raw, 'utf8').subarray(0, MAX_FILE_DIFF_BYTES).toString('utf8')
    : raw;
  return {
    path: filePath,
    patch,
    truncated,
    binary: /^Binary files .* differ$/m.test(raw),
  };
}
