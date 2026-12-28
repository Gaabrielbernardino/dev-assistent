import { createHash } from 'node:crypto';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  captureUndoBaseline,
  getCurrentBranch,
  git,
  isGitRepo,
  readHeadSha,
} from './git-undo.js';

/** Cópia isolada (git worktree) onde os agentes de uma sessão trabalham. */
export type SessionWorktree = {
  /** Raiz da cópia no disco. */
  path: string;
  /** Pasta do projeto dentro da cópia (difere de `path` em monorepo). */
  cwd: string;
  /** Pasta original do projeto, dona do repositório. */
  repoPath: string;
  /** Branch exclusiva da cópia (`da/…`). */
  branch: string;
  /** Branch e commit de onde a cópia partiu. */
  baseBranch: string | null;
  baseSha: string;
  /** Arquivos sem commit no projeto ao criar — não vieram para a cópia. */
  uncommittedAtCreation: number;
};

/** O que se perde ao remover a cópia. */
export type WorktreeWork = {
  /** Arquivos alterados sem commit. */
  files: number;
  /** Commits que só existem na cópia. */
  commits: number;
};

function slugify(value: string, max: number): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, max)
    .replace(/^-+|-+$/g, '');
}

/** `da/<título>-<id>`: legível e sem colisão entre sessões de mesmo nome. */
export function worktreeBranchName(title: string, sessionId: string): string {
  return `da/${slugify(title, 40) || 'sessao'}-${sessionId.slice(0, 4)}`;
}

/** Caminho curto: o Windows limita o tamanho total dos caminhos. */
export function worktreeDir(
  root: string,
  repoPath: string,
  sessionId: string,
): string {
  const resolved = path.resolve(repoPath);
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 6);
  const name = slugify(path.basename(resolved), 24) || 'projeto';
  return path.join(root, `${name}-${hash}`, sessionId.slice(0, 8));
}

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** Exige o `.git` da própria cópia: uma pasta acima também pode ser repositório. */
export async function isWorktreeOnDisk(
  worktree: Pick<SessionWorktree, 'path'>,
): Promise<boolean> {
  return (
    (await exists(path.join(worktree.path, '.git'))) &&
    (await isGitRepo(worktree.path))
  );
}

function assertInsideRoot(root: string, target: string): void {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Pasta fora da área de cópias isoladas: ${target}`);
  }
}

async function countUncommitted(cwd: string, scope: string[]): Promise<number> {
  const status = await git(cwd, ['status', '--porcelain', ...scope]);
  if (status.code !== 0) {
    throw new Error(`Não foi possível ler o estado de ${cwd}: ${status.stderr}`);
  }
  return status.stdout.split(/\r?\n/).filter(Boolean).length;
}

async function branchTip(cwd: string, branch: string): Promise<string | null> {
  const result = await git(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ]);
  return result.code === 0 && result.stdout ? result.stdout : null;
}

/**
 * Cria a cópia a partir do commit atual do projeto. Não toca na pasta original
 * (nem arquivos, nem stage), então funciona com outro agente trabalhando nela.
 */
export async function createSessionWorktree(input: {
  root: string;
  repoPath: string;
  sessionId: string;
  title: string;
}): Promise<SessionWorktree> {
  const repoPath = path.resolve(input.repoPath);
  if (!(await isGitRepo(repoPath))) {
    throw new Error('A cópia isolada precisa que o projeto seja um repositório git.');
  }
  const baseSha = await readHeadSha(repoPath);
  if (!baseSha) {
    throw new Error(
      'O projeto ainda não tem nenhum commit. Faça o primeiro commit para usar cópias isoladas.',
    );
  }

  const [baseBranch, prefix, uncommittedAtCreation] = await Promise.all([
    getCurrentBranch(repoPath),
    git(repoPath, ['rev-parse', '--show-prefix']),
    countUncommitted(repoPath, ['--', '.']),
  ]);
  const branch = worktreeBranchName(input.title, input.sessionId);
  const target = worktreeDir(input.root, repoPath, input.sessionId);
  if (await exists(target)) {
    throw new Error(`Já existe uma pasta em ${target}.`);
  }

  await mkdir(path.dirname(target), { recursive: true });
  const branchExisted = Boolean(await branchTip(repoPath, branch));
  const add = await git(repoPath, [
    'worktree',
    'add',
    '-b',
    branch,
    target,
    baseSha,
  ]);
  if (add.code !== 0) {
    await rm(target, { recursive: true, force: true }).catch(() => undefined);
    await git(repoPath, ['worktree', 'remove', '--force', target]);
    if (!branchExisted) await git(repoPath, ['branch', '-D', branch]);
    throw new Error(
      `Não foi possível criar a cópia isolada: ${add.stderr || add.stdout}`,
    );
  }

  const cwd = path.join(target, prefix.stdout);
  // Subpasta ainda sem nenhum arquivo commitado não vem no checkout.
  await mkdir(cwd, { recursive: true });
  return {
    path: target,
    cwd,
    repoPath,
    branch,
    baseBranch,
    baseSha,
    uncommittedAtCreation,
  };
}

/** Pasta pronta para executar; recria a partir da branch se alguém a apagou. */
export async function ensureSessionWorktree(
  worktree: SessionWorktree,
): Promise<string> {
  if (!(await isWorktreeOnDisk(worktree))) {
    await mkdir(path.dirname(worktree.path), { recursive: true });
    // `-f`: o git ainda pode ter a pasta apagada registrada.
    const add = await git(worktree.repoPath, [
      'worktree',
      'add',
      '-f',
      worktree.path,
      worktree.branch,
    ]);
    if (add.code !== 0) {
      throw new Error(
        `A cópia isolada desta sessão não está mais no disco e não foi possível recriá-la: ${add.stderr || add.stdout}`,
      );
    }
  }
  await mkdir(worktree.cwd, { recursive: true });
  return worktree.cwd;
}

/** Trabalho que só existe na cópia. Commits já mesclados ou enviados não contam. */
export async function inspectSessionWorktree(
  worktree: SessionWorktree,
): Promise<WorktreeWork> {
  const onDisk = await isWorktreeOnDisk(worktree);
  const cwd = onDisk ? worktree.path : worktree.repoPath;
  const tips = [
    ...(onDisk ? ['HEAD'] : []),
    ...((await branchTip(cwd, worktree.branch))
      ? [`refs/heads/${worktree.branch}`]
      : []),
  ];
  const files = onDisk ? await countUncommitted(cwd, []) : 0;
  if (tips.length === 0) return { files, commits: 0 };

  const ahead = await git(cwd, [
    'rev-list',
    '--count',
    ...tips,
    '--not',
    worktree.baseSha,
    `--exclude=${worktree.branch}`,
    '--branches',
    '--remotes',
  ]);
  const commits = Number.parseInt(ahead.stdout, 10);
  if (ahead.code !== 0 || !Number.isFinite(commits)) {
    throw new Error(
      `Não foi possível conferir os commits da cópia isolada: ${ahead.stderr}`,
    );
  }
  return { files, commits };
}

/**
 * Remove a cópia e a branch dela. Antes, guarda tudo (commits e arquivos sem
 * commit) em refs de recuperação; sem conseguir guardar, não remove nada.
 */
export async function removeSessionWorktree(
  root: string,
  worktree: SessionWorktree,
): Promise<{ recoveryRefs: string[] }> {
  assertInsideRoot(root, worktree.path);
  const { repoPath, branch } = worktree;
  const recoveryRefs: string[] = [];
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const refBase = `refs/dev-assistent/removed/${branch.replace(/^da\//, '')}-${stamp}`;
  const keep = async (name: string, sha: string | null) => {
    const ref = `${refBase}/${name}`;
    const stored = sha ? await git(repoPath, ['update-ref', ref, sha]) : null;
    if (stored?.code !== 0) {
      throw new Error(
        'Não foi possível guardar uma cópia de recuperação. Nada foi removido.',
      );
    }
    recoveryRefs.push(ref);
  };

  const onDisk = await isWorktreeOnDisk(worktree);
  const work = await inspectSessionWorktree(worktree);
  if (work.files > 0) {
    await keep('files', await captureUndoBaseline(worktree.path));
  }
  if (work.commits > 0) {
    if (onDisk) await keep('head', await readHeadSha(worktree.path));
    const tip = await branchTip(repoPath, branch);
    if (tip) await keep('branch', tip);
  }

  if (await exists(worktree.path)) {
    // Renomear antes: com algum programa usando a pasta, falha aqui sem perder nada.
    const trash = `${worktree.path}.removing-${Date.now()}`;
    await renameWithRetry(worktree.path, trash);
    // `rm` do Node não atravessa junctions (ex.: node_modules ligado a outra pasta).
    await rm(trash, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    }).catch(() => undefined);
  }
  await git(repoPath, ['worktree', 'remove', '--force', worktree.path]);
  await git(repoPath, ['branch', '-D', branch]);
  return { recoveryRefs };
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= 4) {
        throw new Error(
          `A pasta ${from} está em uso. Feche terminais e editores abertos nela e tente de novo.`,
          { cause: error },
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

/** Início da mensagem de todo merge feito pela mesa. */
const INTEGRATION_PREFIX = 'Integra a cópia isolada';

/** O que aconteceria ao trazer a cópia para a pasta do projeto. */
export type WorktreeIntegration = {
  branch: string;
  /** Branch atual do projeto, que recebe o merge. */
  targetBranch: string | null;
  baseBranch: string | null;
  /** Arquivos que entram no projeto. */
  files: string[];
  /** Quantos arquivos da cópia ainda precisam de commit. */
  uncommitted: number;
  conflicts: string[];
  /** Motivos que impedem integrar agora. */
  blockers: string[];
};

/** Lista separada por NUL: preserva acentos e espaços nos nomes. */
async function listPaths(cwd: string, args: string[]): Promise<string[]> {
  const result = await git(cwd, args);
  if (result.code !== 0) {
    throw new Error(`Não foi possível listar os arquivos: ${result.stderr}`);
  }
  return result.stdout.split('\0').filter(Boolean);
}

async function mergeInProgress(cwd: string): Promise<boolean> {
  const head = await git(cwd, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']);
  return head.code === 0;
}

async function checkedOutBranch(cwd: string): Promise<string | null> {
  const ref = await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return ref.code === 0 && ref.stdout ? ref.stdout : null;
}

/** Só leitura: não mexe em arquivos, stage nem branches. */
export async function previewWorktreeIntegration(
  worktree: SessionWorktree,
): Promise<WorktreeIntegration> {
  await ensureSessionWorktree(worktree);
  const { repoPath, branch, baseBranch } = worktree;
  const top = await git(repoPath, ['rev-parse', '--show-toplevel']);
  if (top.code !== 0) {
    throw new Error(`Não foi possível ler o projeto: ${top.stderr}`);
  }
  const project = top.stdout;
  const [targetBranch, copyBranch, uncommitted] = await Promise.all([
    checkedOutBranch(project),
    checkedOutBranch(worktree.path),
    countUncommitted(worktree.path, ['--untracked-files=all']),
  ]);

  const blockers: string[] = [];
  if (!targetBranch) {
    blockers.push('O projeto não está em nenhuma branch (HEAD solto).');
  }
  if (copyBranch !== branch) {
    blockers.push(`A cópia saiu da branch ${branch}. Volte para ela antes.`);
  }
  if (await mergeInProgress(project)) {
    blockers.push('O projeto tem um merge em andamento. Conclua ou aborte antes.');
  }
  const unmerged = await listPaths(worktree.path, [
    'diff',
    '--name-only',
    '--diff-filter=U',
    '-z',
  ]);
  if (unmerged.length > 0 || (await mergeInProgress(worktree.path))) {
    blockers.push('A cópia tem um merge em andamento ou conflitos sem resolver.');
  }

  // Snapshot com o que ainda não tem commit, para simular o merge completo.
  const tip = await captureUndoBaseline(worktree.path);
  if (!tip) throw new Error('Não foi possível ler o estado da cópia isolada.');
  const files = await listPaths(project, [
    'diff',
    '--name-only',
    '--no-renames',
    '-z',
    `HEAD...${tip}`,
  ]);
  if (files.length === 0) blockers.push('Não há nada novo para integrar.');

  const staged = await listPaths(project, ['diff', '--cached', '--name-only', '-z']);
  if (staged.length > 0) {
    blockers.push(
      `O projeto tem ${staged.length} arquivo(s) no stage. Faça o commit ou tire do stage antes.`,
    );
  }
  const dirty = new Set([
    ...(await listPaths(project, ['diff', '--name-only', '--no-renames', '-z'])),
    ...(await listPaths(project, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ])),
  ]);
  const overlap = files.filter((file) => dirty.has(file));
  if (overlap.length > 0) {
    blockers.push(
      `O projeto tem alterações sem commit em arquivos que seriam sobrescritos: ${overlap.join(', ')}.`,
    );
  }

  const conflicts: string[] = [];
  if (files.length > 0) {
    const merge = await git(project, [
      '-c',
      'core.quotepath=false',
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      'HEAD',
      tip,
    ]);
    if (merge.code === 1) {
      conflicts.push(...merge.stdout.split(/\r?\n/).slice(1).filter(Boolean));
      blockers.push('Há conflitos com o que mudou no projeto.');
    } else if (merge.code !== 0) {
      blockers.push(
        `Não foi possível simular o merge (precisa de git 2.38 ou mais novo): ${merge.stderr}`,
      );
    }
  }

  return {
    branch,
    targetBranch,
    baseBranch,
    files,
    uncommitted,
    conflicts,
    blockers,
  };
}

/**
 * Faz o commit do que falta na cópia e o merge dela na branch atual do projeto.
 * Se o merge falhar, é abortado; a cópia continua existindo nos dois casos.
 */
export async function integrateSessionWorktree(
  worktree: SessionWorktree,
  message: string,
): Promise<{ targetBranch: string; files: number }> {
  const preview = await previewWorktreeIntegration(worktree);
  if (preview.blockers.length > 0 || !preview.targetBranch) {
    throw new Error(preview.blockers.join(' '));
  }
  const title = message.trim();
  if (!title) throw new Error('Escreva a mensagem do commit.');

  if (preview.uncommitted > 0) {
    const add = await git(worktree.path, ['add', '-A']);
    const commit =
      add.code === 0 ? await git(worktree.path, ['commit', '-m', title]) : add;
    if (commit.code !== 0) {
      throw new Error(
        `Não foi possível fazer o commit na cópia: ${commit.stderr || commit.stdout}`,
      );
    }
  }

  const merge = await git(worktree.repoPath, [
    'merge',
    '--no-ff',
    '-m',
    `${INTEGRATION_PREFIX} ${worktree.branch}: ${title}`,
    worktree.branch,
  ]);
  if (merge.code !== 0) {
    if (await mergeInProgress(worktree.repoPath)) {
      await git(worktree.repoPath, ['merge', '--abort']);
    }
    throw new Error(
      `O merge falhou e foi abortado: ${merge.stderr || merge.stdout}`,
    );
  }
  return { targetBranch: preview.targetBranch, files: preview.files.length };
}

/**
 * Uma cópia foi integrada depois do snapshot? Restaurá-lo apagaria o que veio
 * dela.
 */
export async function hasIntegrationSince(
  cwd: string,
  snapshot: string,
): Promise<boolean> {
  const log = await git(cwd, [
    'log',
    '--merges',
    '--format=%H',
    `--grep=^${INTEGRATION_PREFIX}`,
    `${snapshot}..HEAD`,
  ]);
  return log.code === 0 && Boolean(log.stdout);
}
