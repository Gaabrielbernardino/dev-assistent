import { execFile } from 'node:child_process';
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

  const branches: GitBranchInfo[] = [];

  for (const name of [...localNames].sort((a, b) => a.localeCompare(b))) {
    branches.push({
      name,
      current: current === name,
      scope: 'local',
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

  if (await isDirty(cwd)) {
    return {
      ok: false,
      branch: await getCurrentBranch(cwd),
      summary:
        'Há mudanças locais não commitadas. Faça commit ou stash antes de trocar de branch.',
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
    return {
      ok: false,
      branch: await getCurrentBranch(cwd),
      summary:
        result.stderr ||
        result.stdout ||
        `Falha ao trocar para "${name}".`,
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
