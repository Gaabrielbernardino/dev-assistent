import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type PushSyncOk = {
  ok: true;
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
};

export type PushSyncBlocked = {
  ok: false;
  reason: string;
  branch?: string;
  upstream?: string;
  ahead?: number;
  behind?: number;
};

export type PushSyncCheck = PushSyncOk | PushSyncBlocked;

async function git(
  cwd: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      timeout: 120_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_PAGER: 'cat',
        PAGER: 'cat',
      },
    });
    return {
      code: 0,
      stdout: String(stdout ?? '').trimEnd(),
      stderr: String(stderr ?? '').trimEnd(),
    };
  } catch (error) {
    const err = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      code: typeof err.code === 'number' ? err.code : 1,
      stdout: String(err.stdout ?? '').trimEnd(),
      stderr: String(err.stderr ?? err.message ?? '').trimEnd(),
    };
  }
}

/** `git rev-list --left-right --count A...B` → "ahead\\tbehind". */
export function parseLeftRightCount(
  stdout: string,
): { ahead: number; behind: number } | null {
  const match = stdout.trim().match(/^(\d+)\s+(\d+)$/);
  if (!match) return null;
  return { ahead: Number(match[1]), behind: Number(match[2]) };
}

export function isPushArgv(argv: string[]): boolean {
  return (argv[0] || '').toLowerCase() === 'push';
}

export function isForcePushArgv(argv: string[]): boolean {
  return argv.some(
    (token) =>
      token === '-f' ||
      token === '--force' ||
      token.startsWith('--force=') ||
      token === '--force-with-lease' ||
      token.startsWith('--force-with-lease='),
  );
}

export function pushBlockedMessage(input: {
  branch: string;
  upstream: string;
  ahead: number;
  behind: number;
}): string {
  if (input.behind > 0 && input.ahead > 0) {
    return (
      `Push bloqueado: “${input.branch}” divergiu de ${input.upstream} ` +
      `(${input.ahead} à frente e ${input.behind} atrás). ` +
      `Faça pull/rebase, resolva o conflito e só então peça push. ` +
      `A mesa não faz force push.`
    );
  }
  return (
    `Push bloqueado: “${input.branch}” está ${input.behind} commit(s) atrás de ${input.upstream}. ` +
    `Atualize com pull (ou rebase) antes de subir — a mesa não empurra branch desatualizada. ` +
    `Se o pull gerar conflito, use Resolver conflitos no painel de diffs (local vs remote por bloco).`
  );
}

export function looksLikeMissingUpstream(stderr: string, stdout = ''): boolean {
  const text = `${stderr}\n${stdout}`;
  return /no upstream|has no upstream|set-upstream|set the remote as upstream|does not have a tracking/i.test(
    text,
  );
}

/**
 * Fetch do remote de tracking e recusa push se local estiver atrás ou divergente.
 * Sem upstream: permite (novo branch / primeiro `-u`).
 */
export async function assertSafeToPush(cwd: string): Promise<PushSyncCheck> {
  const branchResult = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branchResult.code !== 0) {
    return {
      ok: false,
      reason: `Não foi possível ler a branch atual: ${branchResult.stderr || branchResult.stdout}`,
    };
  }
  const branch = branchResult.stdout.trim();
  if (!branch || branch === 'HEAD') {
    return {
      ok: false,
      reason:
        'Push bloqueado: HEAD detached. Faça checkout de uma branch antes de subir.',
      branch,
    };
  }

  const upstreamResult = await git(cwd, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{upstream}',
  ]);
  if (upstreamResult.code !== 0) {
    // Sem tracking: push -u é o caminho; não há “atrás da remote” conhecido.
    return { ok: true, branch, upstream: null, ahead: 0, behind: 0 };
  }

  const upstream = upstreamResult.stdout.trim();
  const remote = upstream.includes('/')
    ? upstream.slice(0, upstream.indexOf('/'))
    : 'origin';

  const fetch = await git(cwd, ['fetch', remote, '--prune']);
  if (fetch.code !== 0) {
    return {
      ok: false,
      reason: [
        `Push bloqueado: não deu para atualizar ${remote} antes do push.`,
        fetch.stderr || fetch.stdout,
        'Confira a rede/credenciais e tente de novo (a mesa não sobe sem saber se a remote avançou).',
      ]
        .filter(Boolean)
        .join('\n'),
      branch,
      upstream,
    };
  }

  const counts = await git(cwd, [
    'rev-list',
    '--left-right',
    '--count',
    `HEAD...${upstream}`,
  ]);
  if (counts.code !== 0) {
    return {
      ok: false,
      reason: `Push bloqueado: falha ao comparar com ${upstream}: ${counts.stderr || counts.stdout}`,
      branch,
      upstream,
    };
  }

  const parsed = parseLeftRightCount(counts.stdout);
  if (!parsed) {
    return {
      ok: false,
      reason: `Push bloqueado: resposta inesperada ao comparar com ${upstream}: ${counts.stdout}`,
      branch,
      upstream,
    };
  }

  if (parsed.behind > 0) {
    return {
      ok: false,
      reason: pushBlockedMessage({
        branch,
        upstream,
        ahead: parsed.ahead,
        behind: parsed.behind,
      }),
      branch,
      upstream,
      ahead: parsed.ahead,
      behind: parsed.behind,
    };
  }

  return {
    ok: true,
    branch,
    upstream,
    ahead: parsed.ahead,
    behind: parsed.behind,
  };
}

/** Gate para argv `git push …` (painel + comando direto). */
export async function guardPushArgv(
  cwd: string,
  argv: string[],
): Promise<PushSyncCheck | null> {
  if (!isPushArgv(argv)) return null;
  if (isForcePushArgv(argv)) {
    return {
      ok: false,
      reason:
        'Force push não é permitido pela mesa. Atualize com pull/rebase ou faça force push manualmente no terminal se tiver certeza.',
    };
  }
  return assertSafeToPush(cwd);
}
