import { execFile } from 'node:child_process';
import {
  mkdir,
  copyFile,
  readdir,
  readFile,
  rm,
  access,
} from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { withTemporaryIndex } from './git-temp-index.js';

const execFileAsync = promisify(execFile);

/** Limite duro: se o diff for maior que isso, recusa desfazer (anti “apagar o projeto”). */
export const MAX_UNDO_FILE_CHANGES = 200;

/** Caminhos que nunca podem ser apagados/alterados pelo clean seletivo do undo. */
const PROTECTED_PREFIXES = [
  'apps/data/',
  'apps\\data\\',
  '.env',
  '.git/',
  '.git\\',
  'node_modules/',
  'node_modules\\',
  '.next/',
  '.next\\',
  '.venv/',
  '.venv\\',
];

export type UndoResult = {
  ok: boolean;
  summary: string;
  recoveryRef?: string;
};

/** Identidade dos snapshots: não depende do user.name/email do repositório. */
const SNAPSHOT_IDENTITY: NodeJS.ProcessEnv = {
  GIT_AUTHOR_NAME: 'dev-assistent',
  GIT_AUTHOR_EMAIL: 'snapshot@dev-assistent.local',
  GIT_COMMITTER_NAME: 'dev-assistent',
  GIT_COMMITTER_EMAIL: 'snapshot@dev-assistent.local',
};

export async function git(
  cwd: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: env ? { ...process.env, ...env } : process.env,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim(), code: 0 };
  } catch (error) {
    const err = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      stdout: String(err.stdout ?? '').trim(),
      stderr: String(err.stderr ?? err.message ?? '').trim(),
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  const result = await git(cwd, ['rev-parse', '--is-inside-work-tree']);
  return result.code === 0 && result.stdout === 'true';
}

/** SHA completo do HEAD; null fora de repo ou sem commits. */
export async function readHeadSha(cwd: string): Promise<string | null> {
  const result = await git(cwd, ['rev-parse', 'HEAD']);
  return result.code === 0 && result.stdout ? result.stdout : null;
}

/** Nome da branch atual (`HEAD` detached → null ou SHA curto). */
export async function getCurrentBranch(cwd: string): Promise<string | null> {
  // Caminho rápido: raiz do repo com `.git/HEAD` apontando para uma branch —
  // evita 2 spawns de git (~100ms no Windows). Worktree/submódulo/detached caem no fallback.
  try {
    const head = await readFile(path.join(cwd, '.git', 'HEAD'), 'utf8');
    const match = /^ref:\s*refs\/heads\/(.+?)\s*$/.exec(head.trim());
    if (match?.[1]) return match[1];
  } catch {
    // sem .git/HEAD legível — fallback abaixo
  }
  if (!(await isGitRepo(cwd))) return null;
  const named = await git(cwd, ['branch', '--show-current']);
  if (named.code === 0 && named.stdout) return named.stdout;
  const short = await git(cwd, ['rev-parse', '--short', 'HEAD']);
  if (short.code === 0 && short.stdout) return `detached@${short.stdout}`;
  return null;
}

function isProtectedPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  if (normalized === '.env' || normalized.startsWith('.env.')) return true;
  return PROTECTED_PREFIXES.some((prefix) => {
    const p = prefix.replace(/\\/g, '/');
    return normalized === p.replace(/\/$/, '') || normalized.startsWith(p);
  });
}

/**
 * Snapshot completo do working tree (inclui untracked) como commit solto sobre o
 * HEAD. Usa um index temporário: não mexe no stage do usuário e pode rodar em
 * paralelo com outros comandos git.
 */
export async function captureUndoBaseline(
  cwd: string,
): Promise<string | null> {
  if (!(await isGitRepo(cwd))) return null;
  const head = await readHeadSha(cwd);
  if (!head) return null;

  return withTemporaryIndex(cwd, async (env) => {
    const add = await git(cwd, ['add', '-A'], env);
    if (add.code !== 0) return null;

    const tree = await git(cwd, ['write-tree'], env);
    if (tree.code !== 0 || !tree.stdout) return null;

    // Working tree limpo: o próprio HEAD já é o snapshot.
    const headTree = await git(cwd, ['rev-parse', `${head}^{tree}`]);
    if (headTree.code === 0 && headTree.stdout === tree.stdout) return head;

    const commit = await git(
      cwd,
      ['commit-tree', tree.stdout, '-p', head, '-m', 'dev-assistent snapshot'],
      SNAPSHOT_IDENTITY,
    );
    return commit.code === 0 && commit.stdout ? commit.stdout : null;
  });
}

async function resolveCommit(
  cwd: string,
  rev: string,
): Promise<string | null> {
  const result = await git(cwd, ['rev-parse', '--verify', `${rev}^{commit}`]);
  if (result.code !== 0 || !result.stdout) return null;
  return result.stdout;
}

async function listChangedFiles(
  cwd: string,
  fromRev: string,
  toRev: string,
): Promise<string[]> {
  const result = await git(cwd, [
    'diff',
    '--name-only',
    '--diff-filter=ACDMRTUXB',
    fromRev,
    toRev,
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function listAddedFiles(
  cwd: string,
  fromRev: string,
  toRev: string,
): Promise<string[]> {
  const result = await git(cwd, [
    'diff',
    '--name-only',
    '--diff-filter=A',
    fromRev,
    toRev,
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Copia `apps/data/*` para `apps/data/.undo-backup/<stamp>/` quando existir.
 * Falha de backup não é silenciosa no summary, mas não bloqueia se a pasta não existir.
 */
export async function backupProjectDataDir(
  cwd: string,
  stamp: string,
): Promise<string | null> {
  const dataDir = path.join(cwd, 'apps', 'data');
  try {
    await access(dataDir);
  } catch {
    return null;
  }

  const backupRoot = path.join(dataDir, '.undo-backup', stamp);
  await mkdir(backupRoot, { recursive: true });

  const entries = await readdir(dataDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name.startsWith('.')) continue;
    await copyFile(
      path.join(dataDir, entry.name),
      path.join(backupRoot, entry.name),
    );
  }
  return backupRoot;
}

/**
 * Restaura só o working tree/index ao snapshot da solicitação — sem `reset --hard`
 * e sem `clean -fd` no repositório inteiro.
 *
 * Sempre grava um ref de recuperação antes de mutar.
 */
export async function restoreUndoBaseline(
  cwd: string,
  baseline: string,
  options?: { orderId?: string },
): Promise<UndoResult> {
  if (!(await isGitRepo(cwd))) {
    return {
      ok: false,
      summary: 'Pasta do projeto não é um repositório git — não dá para desfazer.',
    };
  }

  const baselineSha = await resolveCommit(cwd, baseline);
  if (!baselineSha) {
    return {
      ok: false,
      summary:
        'Snapshot da solicitação inválido ou irrecuperável — desfazer recusado por segurança.',
    };
  }

  // 1) Snapshot de recuperação do estado ATUAL (obrigatório).
  const recoverySha = await captureUndoBaseline(cwd);
  if (!recoverySha) {
    return {
      ok: false,
      summary:
        'Não foi possível criar snapshot de recuperação — desfazer abortado (nada foi alterado).',
    };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const orderKey = (options?.orderId ?? 'manual').replace(/[^a-zA-Z0-9_-]/g, '');
  const recoveryRef = `refs/dev-assistent/pre-undo/${orderKey}-${stamp}`;
  const storeRef = await git(cwd, ['update-ref', recoveryRef, recoverySha]);
  if (storeRef.code !== 0) {
    return {
      ok: false,
      summary:
        'Falha ao gravar ref de recuperação — desfazer abortado (nada foi alterado).',
    };
  }

  // 2) Backup dos JSON de apps/data (histórico de solicitações, etc.).
  let dataBackup: string | null = null;
  try {
    dataBackup = await backupProjectDataDir(cwd, `${orderKey}-${stamp}`);
  } catch (error) {
    return {
      ok: false,
      summary: `Backup de apps/data falhou — desfazer abortado: ${
        error instanceof Error ? error.message : String(error)
      }`,
      recoveryRef,
    };
  }

  // 3) Gate: tamanho do diff baseline → estado atual.
  const changed = await listChangedFiles(cwd, baselineSha, recoverySha);
  if (changed.length === 0) {
    return {
      ok: true,
      summary:
        'Nada a desfazer: o working tree já está igual ao snapshot desta solicitação.',
      recoveryRef,
    };
  }
  if (changed.length > MAX_UNDO_FILE_CHANGES) {
    return {
      ok: false,
      summary: `Desfazer recusado: ${changed.length} arquivos mudariam (limite ${MAX_UNDO_FILE_CHANGES}). Ref de recuperação: ${recoveryRef}`,
      recoveryRef,
    };
  }

  // 4) Gate: se o baseline é ancestral de HEAD e há commits no meio, recusa
  //    (evita “voltar o projeto inteiro” quando o agente commitou).
  const isAncestor = await git(cwd, [
    'merge-base',
    '--is-ancestor',
    baselineSha,
    'HEAD',
  ]);
  if (isAncestor.code === 0) {
    const ahead = await git(cwd, [
      'rev-list',
      '--count',
      `${baselineSha}..HEAD`,
    ]);
    const aheadCount = Number.parseInt(ahead.stdout || '0', 10);
    if (Number.isFinite(aheadCount) && aheadCount > 0) {
      return {
        ok: false,
        summary: `Desfazer recusado: há ${aheadCount} commit(s) depois do snapshot — isso reverteria histórico. Recuperação em ${recoveryRef}`,
        recoveryRef,
      };
    }
  }

  // 5) Restaura arquivos rastreados a partir da árvore do baseline — HEAD permanece.
  const restore = await git(cwd, [
    'restore',
    `--source=${baselineSha}`,
    '--worktree',
    '--staged',
    '.',
  ]);
  if (restore.code !== 0) {
    // Tenta reverter com o recovery se restore falhou no meio.
    await git(cwd, [
      'restore',
      `--source=${recoverySha}`,
      '--worktree',
      '--staged',
      '.',
    ]);
    return {
      ok: false,
      summary: `Falha ao restaurar arquivos (${restore.stderr || restore.stdout}). Estado atual tentou ser preservado. Ref: ${recoveryRef}`,
      recoveryRef,
    };
  }

  // 6) Remove só arquivos ADICIONADOS entre baseline e recovery (não é clean -fd).
  const added = await listAddedFiles(cwd, baselineSha, recoverySha);
  const deleted: string[] = [];
  const skippedProtected: string[] = [];
  for (const rel of added) {
    if (isProtectedPath(rel)) {
      skippedProtected.push(rel);
      continue;
    }
    const abs = path.join(cwd, rel);
    try {
      await rm(abs, { force: true, recursive: true });
      deleted.push(rel);
    } catch {
      // arquivo já ausente — ok
    }
  }

  const parts = [
    `Alterações desta solicitação desfeitas com segurança (${changed.length} arquivo(s) no diff).`,
    `Recuperação: git restore --source=${recoveryRef} --worktree --staged .`,
  ];
  if (dataBackup) {
    parts.push(`Backup de apps/data em ${dataBackup}`);
  }
  if (deleted.length) {
    parts.push(`Removidos ${deleted.length} arquivo(s) novos desta solicitação.`);
  }
  if (skippedProtected.length) {
    parts.push(
      `Protegidos (não apagados): ${skippedProtected.slice(0, 5).join(', ')}${
        skippedProtected.length > 5 ? '…' : ''
      }`,
    );
  }

  return {
    ok: true,
    summary: parts.join(' '),
    recoveryRef,
  };
}
