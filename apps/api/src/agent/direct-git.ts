import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentProgress } from './agent-progress.js';
import type { AgentRunResult } from './backend.js';
import {
  assertSafeToPush,
  guardPushArgv,
  looksLikeMissingUpstream,
} from './git-push-guard.js';
import { parseGitInput } from './git-runner.js';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

const COMMIT_RE = /\b(commit|commitar|commita)\b/i;
const PUSH_RE =
  /\b(push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b/i;
const ADD_RE =
  /\b(git\s+add|add\s+-A|add\s+--all|stage|staging|stagear|stageia|adiciona(?:r)?\s+(?:tudo\s+)?(?:ao\s+)?(?:stage|staging|índice|indice|index))\b/i;
const STATUS_RE =
  /\b(git\s+status|status\s+do\s+git|ver\s+(?:o\s+)?status)\b/i;
const DIFF_RE = /\b(git\s+diff|diff\s+do\s+git|ver\s+(?:o\s+)?diff)\b/i;
const LOG_RE = /\b(git\s+log|log\s+do\s+git|histórico\s+do\s+git)\b/i;
const FETCH_RE = /\b(git\s+fetch|fetch)\b/i;
const PULL_RE = /\b(git\s+pull|pull)\b/i;
const STASH_LIST_RE = /\b(git\s+stash\s+list|stash\s+list|lista\s+(?:o\s+)?stash)\b/i;
const STASH_PUSH_RE =
  /\b(git\s+stash(?:\s+push)?|guarda(?:r)?\s+(?:no\s+)?stash|stash\s+push)\b/i;
const STASH_POP_RE = /\b(git\s+stash\s+pop|stash\s+pop|aplica(?:r)?\s+(?:o\s+)?stash)\b/i;
const BRANCH_RE =
  /\b(git\s+branch|lista(?:r)?\s+(?:as\s+)?branch(?:es)?|branches)\b/i;

/** Commit/push em fluxo (add+commit e/ou push). */
export type DirectGitWorkflowPlan = {
  kind: 'workflow';
  commit: boolean;
  push: boolean;
};

/** Um comando git argv local (add, status, diff, …). */
export type DirectGitCommandPlan = {
  kind: 'command';
  argv: string[];
  label: string;
};

export type DirectGitPlan = DirectGitWorkflowPlan | DirectGitCommandPlan;

export function isDirectGitWorkflow(
  plan: DirectGitPlan | null | undefined,
): plan is DirectGitWorkflowPlan {
  return plan?.kind === 'workflow';
}

/**
 * Solicitações claros de git — a mesa executa direto (sem Claude/Codex).
 * Cobre commit/push e comandos (add, status, diff, …).
 */
export function resolveDirectGitPlan(
  intent: string | null | undefined,
  utterance: string,
): DirectGitPlan | null {
  if (process.env.AGENT_DIRECT_GIT === '0') return null;

  const text = utterance.trim();
  if (!text) return null;

  // “force push” continua pelo agente (mais perigoso / flags).
  if (/\bforce\s*push\b/i.test(text)) return null;

  // Linha de comando: "git add -A", "git status", …
  const asCommand = tryParseGitCommandLine(text);
  if (asCommand) return asCommand;

  // Linguagem natural → comando único
  const fromPhrase = resolveGitCommandPhrase(text);
  if (fromPhrase) return fromPhrase;

  // “Não faça commit/push” (limites de plano/metodologia) não é solicitação de git.
  if (forbidsGitWrites(text)) return null;

  const commit = intent === 'commit' || COMMIT_RE.test(text);
  const push = intent === 'push' || PUSH_RE.test(text);
  if (!commit && !push) return null;

  return { kind: 'workflow', commit, push };
}

/** Limites do tipo “não vou/faça commit, push…” — não executar git direto. */
function forbidsGitWrites(text: string): boolean {
  const n = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return (
    /\b(nao|sem)\b[\s\S]{0,80}\b(commit|push)\b/.test(n) ||
    /\b(commit|push)\b[\s\S]{0,40}\b(nao|proibido|vedado)\b/.test(n)
  );
}

function tryParseGitCommandLine(text: string): DirectGitCommandPlan | null {
  // Aceita "git …" ou só o subcomando se parecer argv (add -A, status --short).
  const candidate = /^\s*git\b/i.test(text)
    ? text
    : /^(add|status|diff|log|fetch|pull|push|stash|branch|checkout|restore|reset|remote|show|tag|merge|rebase|cherry-pick|rev-parse)\b/i.test(
          text,
        )
      ? `git ${text}`
      : null;
  if (!candidate) return null;

  const parsed = parseGitInput(candidate);
  if (!parsed.ok) return null;

  // Evita capturar frases longas que só começam com palavra git-like.
  if (!/^\s*git\b/i.test(text) && text.split(/\s+/).length > 6) {
    return null;
  }

  let argv = parsed.argv;
  // `git commit -m/-am …` vira o fluxo de commit da mesa: a mensagem é
  // extraída da fala (inclusive sem aspas) e mostrada/editável na confirmação.
  if (
    argv[0]?.toLowerCase() === 'commit' &&
    /^\s*git\b/i.test(text) &&
    isSimpleCommitArgv(argv)
  ) {
    return null;
  }
  // `git add` sem paths → stage all (atalho da mesa).
  if (
    argv[0]?.toLowerCase() === 'add' &&
    argv.length === 1
  ) {
    argv = ['add', '-A'];
  }

  return {
    kind: 'command',
    argv,
    label: ['git', ...argv].join(' '),
  };
}

/** `commit` só com -m/-a/-am (sem --amend, --no-verify, paths…): cabe no fluxo da mesa. */
function isSimpleCommitArgv(argv: string[]): boolean {
  const rest = argv.slice(1);
  let afterMessageFlag = false;
  for (const token of rest) {
    if (afterMessageFlag) continue; // resto da linha é a mensagem
    if (/^-[am]+$/i.test(token)) {
      if (/m/i.test(token)) afterMessageFlag = true;
      continue;
    }
    return false;
  }
  return true;
}

function resolveGitCommandPhrase(text: string): DirectGitCommandPlan | null {
  // Commit/push em NL ficam no workflow (abaixo), não aqui.
  if (COMMIT_RE.test(text) || PUSH_RE.test(text)) return null;

  if (ADD_RE.test(text)) {
    return { kind: 'command', argv: ['add', '-A'], label: 'git add -A' };
  }
  if (STATUS_RE.test(text)) {
    return {
      kind: 'command',
      argv: ['status', '--short', '--branch'],
      label: 'git status',
    };
  }
  if (DIFF_RE.test(text)) {
    return { kind: 'command', argv: ['diff'], label: 'git diff' };
  }
  if (LOG_RE.test(text)) {
    return {
      kind: 'command',
      argv: ['log', '--oneline', '--decorate', '-n', '20'],
      label: 'git log',
    };
  }
  if (STASH_LIST_RE.test(text)) {
    return { kind: 'command', argv: ['stash', 'list'], label: 'git stash list' };
  }
  if (STASH_POP_RE.test(text)) {
    return { kind: 'command', argv: ['stash', 'pop'], label: 'git stash pop' };
  }
  if (STASH_PUSH_RE.test(text)) {
    return {
      kind: 'command',
      argv: ['stash', 'push', '-u', '-m', 'dev-assistant'],
      label: 'git stash push',
    };
  }
  if (FETCH_RE.test(text) && !PULL_RE.test(text)) {
    return {
      kind: 'command',
      argv: ['fetch', '--all', '--prune'],
      label: 'git fetch',
    };
  }
  if (PULL_RE.test(text)) {
    return { kind: 'command', argv: ['pull'], label: 'git pull' };
  }
  if (BRANCH_RE.test(text)) {
    return { kind: 'command', argv: ['branch', '-vv'], label: 'git branch' };
  }
  return null;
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
    /(?:^|\s)-[a-z]*m\s+["“']([^"”']+)["”']/i,
    /\b--message[=\s]+["“']?([^"”'\n]+)["”']?/i,
    // `git commit -am fix: add chat` (mensagem sem aspas até o fim da linha)
    /\bgit\s+commit\b[^\n]*?\s-[a-z]*m\s+([^\n"“']+)$/i,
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
 * Git local na mesa (comando único ou fluxo commit/push), com progresso.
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

  if (input.plan.kind === 'command') {
    const label = input.plan.label || ['git', ...input.plan.argv].join(' ');
    const pushGuard = await guardPushArgv(input.localPath, input.plan.argv);
    if (pushGuard && !pushGuard.ok) {
      await report(input.onProgress, 'Push bloqueado', pushGuard.reason, events);
      return { ok: false, summary: pushGuard.reason };
    }
    await report(input.onProgress, label, null, events);
    const result = await git(input.localPath, input.plan.argv);
    const body = result.stdout || result.stderr || '(sem saída)';
    lines.push(`$ ${label}\n${body}`);
    if (result.code !== 0) {
      return {
        ok: false,
        summary: [
          `Falha em ${label}`,
          result.stderr || result.stdout,
          ...lines,
        ].join('\n'),
      };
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
    await report(input.onProgress, 'Checando remote antes do push…', null, events);
    const sync = await assertSafeToPush(input.localPath);
    if (!sync.ok) {
      await report(input.onProgress, 'Push bloqueado', sync.reason, events);
      return {
        ok: false,
        summary: [sync.reason, ...lines].join('\n\n'),
      };
    }

    await report(
      input.onProgress,
      'git push',
      sync.upstream
        ? `${sync.branch} → ${sync.upstream}`
        : `${sync.branch} (sem upstream)`,
      events,
    );
    const push = await git(input.localPath, ['push']);
    if (push.code !== 0) {
      // Só tenta -u quando realmente não há upstream — nunca como retry de non-FF.
      if (!looksLikeMissingUpstream(push.stderr, push.stdout)) {
        return {
          ok: false,
          summary: [
            `Falha em git push`,
            push.stderr || push.stdout,
            ...lines,
          ].join('\n'),
        };
      }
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
