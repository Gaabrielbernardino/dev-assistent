import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { guardPushArgv } from './git-push-guard.js';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

export const GIT_ACTIONS = [
  'status',
  'diff',
  'log',
  'fetch',
  'pull',
  'add',
  'push',
  'stash-list',
  'stash-push',
  'stash-pop',
] as const;

export type GitActionId = (typeof GIT_ACTIONS)[number];

export type GitRunResult = {
  ok: boolean;
  command: string;
  code: number;
  stdout: string;
  stderr: string;
};

function isGitActionId(value: string): value is GitActionId {
  return (GIT_ACTIONS as readonly string[]).includes(value);
}

async function git(
  cwd: string,
  args: string[],
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 90_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_PAGER: 'cat',
        PAGER: 'cat',
        GC_AUTO: '0',
      },
    });
    return { stdout: stdout.trimEnd(), stderr: stderr.trimEnd(), code: 0 };
  } catch (error) {
    const err = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      stdout: String(err.stdout ?? '').trimEnd(),
      stderr: String(err.stderr ?? err.message ?? '').trimEnd(),
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

export function actionToArgv(action: GitActionId): string[] {
  switch (action) {
    case 'status':
      return ['status', '--short', '--branch'];
    case 'diff':
      return ['diff'];
    case 'log':
      return ['log', '--oneline', '--decorate', '-n', '20'];
    case 'fetch':
      return ['fetch', '--all', '--prune'];
    case 'pull':
      return ['pull'];
    case 'add':
      return ['add', '-A'];
    case 'push':
      return ['push'];
    case 'stash-list':
      return ['stash', 'list'];
    case 'stash-push':
      return ['stash', 'push', '-u', '-m', 'dev-assistant'];
    case 'stash-pop':
      return ['stash', 'pop'];
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

const READ_ONLY_SUBCOMMANDS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'fetch',
  'push',
  'blame',
  'grep',
  'describe',
  'shortlog',
  'ls-files',
  'rev-parse',
]);

const BRANCH_LIST_FLAGS = new Set([
  '-a',
  '-r',
  '-v',
  '-vv',
  '--all',
  '--list',
  '--remotes',
  '--show-current',
]);

/**
 * Não altera arquivos, index nem HEAD — seguro com um agente trabalhando.
 * Na dúvida é `false`: o comando espera o agente terminar.
 */
export function isReadOnlyGitArgv(argv: string[]): boolean {
  const [sub, ...args] = argv;
  if (!sub) return true;
  if (READ_ONLY_SUBCOMMANDS.has(sub)) return true;
  if (sub === 'stash') return args[0] === 'list' || args[0] === 'show';
  if (sub === 'branch') return args.every((arg) => BRANCH_LIST_FLAGS.has(arg));
  return false;
}

export function parseGitInput(line: string):
  | { ok: true; argv: string[] }
  | { ok: false; error: string } {
  const trimmed = line.trim();
  if (!trimmed) {
    return { ok: false, error: 'Comando vazio.' };
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) {
    return { ok: false, error: 'Comando vazio.' };
  }

  let argv = tokens;
  if (argv[0]?.toLowerCase() === 'git') {
    argv = argv.slice(1);
  }
  if (argv.length === 0) {
    return { ok: false, error: 'Informe um subcomando git (ex.: status).' };
  }

  // Atalhos nomeados do painel
  if (argv.length === 1 && isGitActionId(argv[0])) {
    return { ok: true, argv: actionToArgv(argv[0]) };
  }

  const validated = validateGitArgv(argv);
  if (!validated.ok) return validated;
  return { ok: true, argv };
}

export function validateGitArgv(
  argv: string[],
): { ok: true; argv: string[] } | { ok: false; error: string } {
  if (argv.length === 0) {
    return { ok: false, error: 'Comando vazio.' };
  }

  const sub = argv[0];
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(sub)) {
    return { ok: false, error: 'Subcomando git inválido.' };
  }

  for (const token of argv) {
    if (token.includes('\0')) {
      return { ok: false, error: 'Argumento inválido.' };
    }
  }

  return { ok: true, argv };
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (quote) {
    current = quote + current;
  }
  if (current) tokens.push(current);
  return tokens;
}

export async function runGitArgv(
  cwd: string,
  argv: string[],
): Promise<GitRunResult> {
  const command = ['git', ...argv].join(' ');
  if (!(await isGitRepo(cwd))) {
    return {
      ok: false,
      command,
      code: 1,
      stdout: '',
      stderr: 'Pasta do projeto não é um repositório git.',
    };
  }

  const validated = validateGitArgv(argv);
  if (!validated.ok) {
    return {
      ok: false,
      command,
      code: 1,
      stdout: '',
      stderr: validated.error,
    };
  }

  const pushGuard = await guardPushArgv(cwd, validated.argv);
  if (pushGuard && !pushGuard.ok) {
    return {
      ok: false,
      command,
      code: 1,
      stdout: '',
      stderr: pushGuard.reason,
    };
  }

  const result = await git(cwd, validated.argv);
  return {
    ok: result.code === 0,
    command,
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export async function runGitAction(
  cwd: string,
  action: GitActionId,
): Promise<GitRunResult> {
  return runGitArgv(cwd, actionToArgv(action));
}
