import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

const COMMIT_RE = /\b(commit|commitar|commita)\b/i;
const PUSH_RE =
  /\b(push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b/i;

/** Commit confirmado na mesa: o agente executa; a UI só confirma a mensagem. */
export function utteranceAsksCommit(
  intent: string | null | undefined,
): boolean {
  return intent === 'commit';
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
