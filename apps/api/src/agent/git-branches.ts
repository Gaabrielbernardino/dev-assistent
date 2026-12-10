import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { getCurrentBranch, isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

export type GitBranchInfo = {
  /** Nome local da branch (sem `origin/`). */
  name: string;
  current: boolean;
  scope: 'local' | 'remote';
  /** Ref remota completa quando `scope === 'remote'` (ex.: `origin/feat`). */
  remoteRef?: string;
  /**
   * Se a branch já está checkout noutro worktree, caminho desse worktree —
   * não dá para `checkout` aqui.
   */
  lockedByWorktree?: string | null;
};

export type GitBranchList = {
  current: string | null;
  branches: GitBranchInfo[];
  dirty: boolean;
};

export type GitCheckoutResult = {
  ok: boolean;
  branch: string | null;
  summary: string;
};

async function git(
  cwd: string,
  args: string[],
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 60_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_PAGER: 'cat',
        PAGER: 'cat',
        GC_AUTO: '0',
      },
    });
    return { stdout: stdout.trim(), stderr: stderr.trim(), code: 0 };
  } catch (error) {
    const err = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
      killed?: boolean;
    };
    return {
      stdout: String(err.stdout ?? '').trim(),
      stderr: String(err.stderr ?? err.message ?? '').trim(),
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

async function isDirty(cwd: string): Promise<boolean> {
  const status = await git(cwd, ['status', '--porcelain']);
  return status.code === 0 && status.stdout.length > 0;
}

function remoteShortName(ref: string): string | null {
  // origin/main → main ; origin/feat/x → feat/x ; skip origin/HEAD
  const slash = ref.indexOf('/');
  if (slash <= 0) return null;
  const short = ref.slice(slash + 1);
  if (!short || short === 'HEAD' || short.startsWith('HEAD/')) return null;
  return short;
}

export async function listGitBranches(
  cwd: string,
  options: { fetch?: boolean } = {},
): Promise<GitBranchList> {
  if (!(await isGitRepo(cwd))) {
    return { current: null, branches: [], dirty: false };
  }

  if (options.fetch) {
    await git(cwd, ['fetch', '--all', '--prune']);
  }

  const current = await getCurrentBranch(cwd);
  const dirty = await isDirty(cwd);

  const locals = await git(cwd, [
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/heads',
  ]);
  const remotes = await git(cwd, [
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/remotes',
  ]);

  const localNames = new Set(
    (locals.code === 0 ? locals.stdout : '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );

  const worktreeLocks = await listBranchWorktreeLocks(cwd);

  const branches: GitBranchInfo[] = [];

  for (const name of [...localNames].sort((a, b) => a.localeCompare(b))) {
    const lockPath = worktreeLocks.get(name) ?? null;
    const lockedElsewhere =
      lockPath && !pathsEqual(lockPath, cwd) ? lockPath : null;
    branches.push({
      name,
      current: current === name,
      scope: 'local',
      lockedByWorktree: lockedElsewhere,
    });
  }

  const remoteLines = (remotes.code === 0 ? remotes.stdout : '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  for (const remoteRef of remoteLines) {
    const short = remoteShortName(remoteRef);
    if (!short) continue;
    if (localNames.has(short)) continue;
    branches.push({
      name: short,
      current: false,
      scope: 'remote',
      remoteRef,
    });
  }

  return { current, branches, dirty };
}

/**
 * Troca para a branch pedida. Remota sem local → cria tracking branch.
 * Recusa se o working tree estiver sujo (evita perda de trabalho).
 */
export async function checkoutGitBranch(
  cwd: string,
  branchName: string,
): Promise<GitCheckoutResult> {
  const name = branchName.trim();
  if (!name) {
    return { ok: false, branch: null, summary: 'Nome da branch vazio.' };
  }
  if (!(await isGitRepo(cwd))) {
    return {
      ok: false,
      branch: null,
      summary: 'Pasta do projeto não é um repositório git.',
    };
  }

  const listed = await listGitBranches(cwd);
  const current = listed.current;
  if (current === name) {
    return {
      ok: true,
      branch: current,
      summary: `Já está em ${name}.`,
    };
  }

  const target = listed.branches.find((item) => item.name === name);
  if (!target) {
    return {
      ok: false,
      branch: current,
      summary: `Branch "${name}" não encontrada (local nem remota conhecida). Atualize as remotas e tente de novo.`,
    };
  }

  if (target.lockedByWorktree) {
    const shortPath = target.lockedByWorktree.replace(/\\/g, '/');
    return {
      ok: false,
      branch: current,
      summary: `A branch "${name}" já está em uso noutro worktree (${shortPath}). Escolha outra branch ou trabalhe nesse worktree.`,
    };
  }

  if (await isDirty(cwd)) {
    return {
      ok: false,
      branch: current,
      summary:
        'Há mudanças locais não commitadas. Faça commit ou stash antes de trocar de branch.',
    };
  }

  let result;
  if (target.scope === 'local') {
    result = await git(cwd, ['checkout', name]);
  } else {
    const remoteRef = target.remoteRef;
    if (!remoteRef) {
      return {
        ok: false,
        branch: current,
        summary: `Ref remota ausente para "${name}".`,
      };
    }
    result = await git(cwd, ['checkout', '-b', name, '--track', remoteRef]);
  }

  if (result.code !== 0) {
    const raw = result.stderr || result.stdout || '';
    const worktreeMatch = raw.match(
      /already used by worktree at ['"]?([^'"\n]+)['"]?/i,
    );
    if (worktreeMatch) {
      const wt = worktreeMatch[1].replace(/\\/g, '/');
      return {
        ok: false,
        branch: await getCurrentBranch(cwd),
        summary: `A branch "${name}" já está em uso no worktree (${wt}). Escolha outra branch ou trabalhe nesse worktree.`,
      };
    }
    return {
      ok: false,
      branch: await getCurrentBranch(cwd),
      summary: raw || `Falha ao trocar para "${name}".`,
    };
  }

  const next = await getCurrentBranch(cwd);
  return {
    ok: true,
    branch: next,
    summary:
      target.scope === 'remote'
        ? `Branch local ${name} criada a partir de ${target.remoteRef}.`
        : `Agora em ${next ?? name}.`,
  };
}

/** branch short name → absolute worktree path where it is checked out. */
export async function listBranchWorktreeLocks(
  cwd: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const listed = await git(cwd, ['worktree', 'list', '--porcelain']);
  if (listed.code !== 0 || !listed.stdout.trim()) return map;

  let currentPath: string | null = null;
  for (const line of listed.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      currentPath = line.slice('worktree '.length).trim();
      continue;
    }
    if (line.startsWith('branch ') && currentPath) {
      const ref = line.slice('branch '.length).trim();
      const short = ref.replace(/^refs\/heads\//, '');
      if (short) map.set(short, currentPath);
    }
    if (line === '') currentPath = null;
  }
  return map;
}

function pathsEqual(a: string, b: string): boolean {
  try {
    return path.resolve(a) === path.resolve(b);
  } catch {
    return a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
  }
}
