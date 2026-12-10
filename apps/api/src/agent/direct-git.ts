import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentProgress } from './agent-progress.js';
import type { AgentRunResult } from './backend.js';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

const COMMIT_RE = /\b(commit|commitar|commita)\b/i;
const PUSH_RE =
  /\b(push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b/i;

export type DirectGitPlan = {
  commit: boolean;
  push: boolean;
};

/**
 * Pedidos claros de commit/push — a mesa executa git direto
 * (sem Claude/Codex), depois da confirmação de alto impacto.
 */
export function resolveDirectGitPlan(
  intent: string | null | undefined,
  utterance: string,
): DirectGitPlan | null {
  if (process.env.AGENT_DIRECT_GIT === '0') return null;

  const text = utterance.trim();
  if (!text) return null;

  const commit =
    intent === 'commit' || COMMIT_RE.test(text);
  const push = intent === 'push' || PUSH_RE.test(text);

  if (!commit && !push) return null;

  // “force push” continua pelo agente (mais perigoso / flags).
  if (/\bforce\s*push\b/i.test(text)) return null;

  return { commit, push };
}

/** Mensagem explícita do usuário/agente na fala. */
export function extractExplicitCommitMessage(
  utterance: string,
): string | null {
  const text = utterance.trim();
  if (!text) return null;

  const patterns = [
    /\bmensagem\s*[:=]\s*["“]?([^"”\n]+)["”]?/i,
    /\bmessage\s*[:=]\s*["“]?([^"”\n]+)["”]?/i,
    /\bcom(?:\s+a)?\s+mensagem\s+["“]([^"”]+)["”]/i,
    /\bcommit(?:ar|a)?\s+(?:com\s+)?["“]([^"”]+)["”]/i,
    /\b-m\s+["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.trim();
    if (value && value.length >= 3) {
      return value.slice(0, 72);
    }
  }
  return null;
}

export function commitMessageFromUtterance(utterance: string): string {
  const explicit = extractExplicitCommitMessage(utterance);
  if (explicit) return explicit;

  const cleaned = utterance
    .replace(COMMIT_RE, ' ')
    .replace(PUSH_RE, ' ')
    .replace(/\bno\s+projeto\b[\s\w-]*/gi, ' ')
    .replace(/\bprojeto\b[\s\w-]*/gi, ' ')
    .replace(/\bmensagem\b/gi, ' ')
    .replace(/\bmessage\b/gi, ' ')
    .replace(/\be\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= 8) {
    return cleaned.slice(0, 72);
  }
  return 'chore: atualizações via Dev Assistant';
}

/** Propõe mensagem: explícita > status curto > fallback da fala. */
export async function proposeCommitMessage(
  localPath: string | null | undefined,
  utterance: string,
): Promise<string> {
  const explicit = extractExplicitCommitMessage(utterance);
  if (explicit) return explicit;

  if (localPath && (await isGitRepo(localPath))) {
    const status = await git(localPath, ['status', '--short']);
    const files = status.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^[\sMADRCU?!]{1,2}\s+/, '').trim())
      .filter(Boolean);
    if (files.length === 1) {
      const name = files[0].split(/[\\/]/).pop() || files[0];
      return `chore: atualiza ${name}`.slice(0, 72);
    }
    if (files.length > 1) {
      return `chore: atualiza ${files.length} arquivos`;
    }
  }

  return commitMessageFromUtterance(utterance);
}

async function git(
  cwd: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 120_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        // Evita cmd.exe (flash). true.exe do Git for Windows quando existir.
        GIT_EDITOR:
          process.env.GIT_EDITOR ||
          (process.platform === 'win32'
            ? 'C:\\Program Files\\Git\\usr\\bin\\true.exe'
            : 'true'),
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

async function report(
  onProgress: ((p: AgentProgress) => void | Promise<void>) | undefined,
  phase: string,
  detail: string | null,
  eventCount: { n: number },
): Promise<void> {
  eventCount.n += 1;
  await onProgress?.({
    phase,
    detail,
    toolName: 'git',
    lastEventAt: new Date().toISOString(),
    eventCount: eventCount.n,
  });
}

/**
 * commit e/ou push locais, com progresso na mesa.
 */
export async function runDirectGit(input: {
  localPath: string;
  utterance: string;
  plan: DirectGitPlan;
  /** Mensagem definida pelo usuário/agente na confirmação. */
  commitMessage?: string | null;
  onProgress?: (progress: AgentProgress) => void | Promise<void>;
}): Promise<AgentRunResult> {
  const events = { n: 0 };
  const lines: string[] = [];

  if (!(await isGitRepo(input.localPath))) {
    return {
      ok: false,
      summary: `Pasta não é um repositório git: ${input.localPath}`,
    };
  }

  await report(
    input.onProgress,
    'Git local (sem agente)…',
    input.localPath,
    events,
  );

  const status = await git(input.localPath, ['status', '--short', '--branch']);
  lines.push(`$ git status --short --branch\n${status.stdout || status.stderr}`);

  if (input.plan.commit) {
    // status --short --branch sempre tem linha de branch; dirty = linhas de arquivo.
    const fileLines = status.stdout
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('##'));
    if (fileLines.length === 0) {
      lines.push('(working tree limpa — nada para commit)');
      await report(
        input.onProgress,
        'Nada para commit',
        'working tree limpa',
        events,
      );
    } else {
      await report(input.onProgress, 'git add -A', null, events);
      const add = await git(input.localPath, ['add', '-A']);
      if (add.code !== 0) {
        return {
          ok: false,
          summary: [`Falha em git add -A`, add.stderr || add.stdout, ...lines].join(
            '\n',
          ),
        };
      }

      const message =
        input.commitMessage?.trim() ||
        commitMessageFromUtterance(input.utterance);
      await report(input.onProgress, 'git commit', message, events);
      // Hooks (husky/vitest) em headless travam minutos — a mesa já confirmou
      // alto impacto. Desligue com AGENT_GIT_NO_VERIFY=0 se quiser hooks.
      const skipHooks = process.env.AGENT_GIT_NO_VERIFY !== '0';
      const commitArgs = skipHooks
        ? ['commit', '-m', message, '--no-verify']
        : ['commit', '-m', message];
      const commit = await git(input.localPath, commitArgs);
      if (commit.code !== 0) {
        const nothing =
          /nothing to commit/i.test(commit.stdout) ||
          /nothing to commit/i.test(commit.stderr);
        if (!nothing) {
          return {
            ok: false,
            summary: [
              `Falha em git commit`,
              commit.stderr || commit.stdout,
              ...lines,
            ].join('\n'),
          };
        }
        lines.push('(nothing to commit)');
      } else {
        lines.push(`$ git commit -m ${JSON.stringify(message)}\n${commit.stdout}`);
      }
    }
  }

  if (input.plan.push) {
    await report(input.onProgress, 'git push', null, events);
    const push = await git(input.localPath, ['push']);
    if (push.code !== 0) {
      // Sem upstream: tenta -u origin HEAD
      const upstream = await git(input.localPath, [
        'push',
        '-u',
        'origin',
        'HEAD',
      ]);
      if (upstream.code !== 0) {
        return {
          ok: false,
          summary: [
            `Falha em git push`,
            upstream.stderr || push.stderr || upstream.stdout || push.stdout,
            ...lines,
          ].join('\n'),
        };
      }
      lines.push(`$ git push -u origin HEAD\n${upstream.stdout || upstream.stderr}`);
    } else {
      lines.push(`$ git push\n${push.stdout || '(ok)'}`);
    }
  }

  await report(input.onProgress, 'Git concluído', null, events);

  return {
    ok: true,
    summary: [
      'Executado pela mesa (git direto, sem agente LLM).',
      ...lines,
    ].join('\n\n'),
  };
}
