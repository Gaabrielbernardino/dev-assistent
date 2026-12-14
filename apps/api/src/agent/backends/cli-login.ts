import { spawn } from 'node:child_process';
import type { AgentProgress } from '../agent-progress.js';
import type {
  AgentBackendId,
  AgentRunInput,
  AgentRunResult,
} from '../backend.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  registerActiveCli,
  resolveBin,
  unregisterActiveCli,
} from './cli-process.js';
import { createUserActionOpener } from './open-user-action.js';
import { toSpawnableCli } from './spawnable-cli.js';

export type CliLoginTarget = Extract<
  AgentBackendId,
  'codex' | 'claude-code' | 'antigravity' | 'cursor'
>;

export type CliLoginRequest = {
  target: CliLoginTarget;
  label: string;
  args: string[];
  binEnvKeys: string[];
  defaultBin: string;
};

const LOGIN_HINT =
  /\b(login|logar|logue|loga|autentic\w*|auth|oauth|integr\w*|conectar|conecte|assin(ar|e))\b/i;

export const LOGIN_BY_TARGET: Record<CliLoginTarget, CliLoginRequest> = {
  codex: {
    target: 'codex',
    label: 'Codex',
    args: ['login'],
    binEnvKeys: ['CODEX_BIN'],
    defaultBin: 'codex',
  },
  'claude-code': {
    target: 'claude-code',
    label: 'Claude Code',
    args: ['auth', 'login'],
    binEnvKeys: ['CLAUDE_CODE_BIN', 'CLAUDE_BIN'],
    defaultBin: 'claude',
  },
  antigravity: {
    target: 'antigravity',
    label: 'Antigravity',
    // Sem args: TUI/OAuth de sign-in (print mode bloqueia /logout e não inicia login).
    args: [],
    binEnvKeys: ['ANTIGRAVITY_BIN', 'AGY_BIN'],
    defaultBin: 'agy',
  },
  cursor: {
    target: 'cursor',
    label: 'Cursor',
    args: ['login'],
    binEnvKeys: ['CURSOR_AGENT_BIN', 'AGENT_BIN'],
    defaultBin: 'agent',
  },
};

/**
 * Solicitações do tipo "rode codex login" / "autenticar o Claude".
 * Não devem passar por agente intermediário: print-timeout mata o
 * servidor local (ex.: :1455) antes do callback OAuth.
 *
 * Se o texto pede login sem nomear o provider, usa `activeProvider`
 * (agente selecionado na mesa).
 */
export function resolveCliLoginFromUtterance(
  utterance: string,
  activeProvider?: AgentBackendId | null,
): CliLoginRequest | null {
  const text = utterance.trim();
  if (!text || !LOGIN_HINT.test(text)) return null;

  const lower = text.toLowerCase();

  if (/\bcodex\b/.test(lower) || /\bopenai\b/.test(lower)) {
    return LOGIN_BY_TARGET.codex;
  }

  if (/\bclaude\b/.test(lower) || /\banthropic\b/.test(lower)) {
    return LOGIN_BY_TARGET['claude-code'];
  }

  if (/\bagy\b/.test(lower) || /\bantigravity\b/.test(lower)) {
    return LOGIN_BY_TARGET.antigravity;
  }

  if (/\bcursor\b/.test(lower) || /\bagent\s+login\b/.test(lower)) {
    return LOGIN_BY_TARGET.cursor;
  }

  if (
    activeProvider === 'codex' ||
    activeProvider === 'claude-code' ||
    activeProvider === 'antigravity' ||
    activeProvider === 'cursor'
  ) {
    return LOGIN_BY_TARGET[activeProvider];
  }

  return null;
}

const LOGIN_MAX_MS = 15 * 60_000;

function loginEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  delete env.CI;
  return env;
}

async function push(
  onProgress: AgentRunInput['onProgress'],
  progress: AgentProgress,
) {
  try {
    await onProgress?.(progress);
  } catch {
    // best-effort
  }
}

/** Login CLI direto: mantém o servidor local vivo até o callback OAuth. */
export async function runDirectCliLogin(
  orderId: string,
  input: AgentRunInput,
  request: CliLoginRequest,
): Promise<AgentRunResult> {
  const resolved =
    (await resolveBackendExecutable(request.target)) ||
    resolveBin(request.binEnvKeys, request.defaultBin);

  let eventCount = 0;
  const bump = async (
    phase: string,
    detail: string | null,
    toolName: string | null = request.target,
  ) => {
    eventCount += 1;
    await push(input.onProgress, {
      phase,
      detail,
      toolName,
      lastEventAt: new Date().toISOString(),
      eventCount,
    });
  };

  await bump(
    `Login ${request.label}: iniciando…`,
    `${resolved} ${request.args.join(' ')}`,
  );

  const spawnable = toSpawnableCli(resolved, request.args);
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(spawnable.command, spawnable.args, {
      cwd: input.localPath,
      env: loginEnv(),
      shell: false,
      windowsHide: true,
      // stdin aberto: Claude pede "Paste code here" se o browser não
      // devolver o callback sozinho — EOF aqui matava o fluxo.
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao iniciar login';
    return {
      ok: false,
      summary: `Não foi possível iniciar login do ${request.label} (${spawnable.command}): ${message}`,
    };
  }

  registerActiveCli(orderId, child as Parameters<typeof registerActiveCli>[1]);
  const userActions = createUserActionOpener();
  const chunks: string[] = [];
  let openedUrl: string | null = null;

  const onChunk = (chunk: string) => {
    chunks.push(chunk);
    const opened = userActions.openFromText(chunk);
    if (opened.length > 0 && !openedUrl) {
      openedUrl = opened[0] ?? null;
      void bump(
        `Login ${request.label}: navegador aberto — conclua a autenticação`,
        openedUrl,
        'user-action',
      );
      return;
    }
    if (/paste code|cole o c[oó]digo/i.test(chunk)) {
      void bump(
        `Login ${request.label}: conclua no navegador e cole o código se pedir`,
        openedUrl ??
          'A página de login deve abrir sozinha; se pedir código, cole na mesa (ou rode o login no terminal).',
        'user-action',
      );
      return;
    }
    if (
      /localhost|127\.0\.0\.1|waiting|browser|authenticate|login server|opening browser|sign in/i.test(
        chunk,
      )
    ) {
      void bump(
        `Login ${request.label}: aguardando você no navegador…`,
        openedUrl ??
          'Mantenha esta execução aberta até a autenticação concluir.',
        'user-action',
      );
    }
  };

  const stdout = child.stdout;
  const stderr = child.stderr;
  if (!stdout || !stderr) {
    unregisterActiveCli(orderId);
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    return {
      ok: false,
      summary: `Login do ${request.label} falhou: stdout/stderr indisponíveis.`,
    };
  }
  stdout.setEncoding('utf8');
  stderr.setEncoding('utf8');
  stdout.on('data', (c: string) => onChunk(c));
  stderr.on('data', (c: string) => onChunk(c));

  const timeout = setTimeout(() => {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }, LOGIN_MAX_MS);

  const exitCode = await new Promise<number | null>((resolve) => {
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code));
  });

  clearTimeout(timeout);
  const cancelled = unregisterActiveCli(orderId);
  const output = chunks.join('').trim();
  userActions.openFromText(output);

  if (cancelled) {
    return {
      ok: false,
      cancelled: true,
      summary: `Login do ${request.label} interrompido pelo usuário.`,
    };
  }

  if (exitCode === 0) {
    return {
      ok: true,
      summary: [
        `Login do ${request.label} concluído com sucesso.`,
        output ? `\n${output.slice(0, 1500)}` : '',
      ].join(''),
      runId: `login-${request.target}-${orderId.slice(0, 8)}`,
      agentId: null,
    };
  }

  return {
    ok: false,
    summary: [
      `Login do ${request.label} não concluído (código ${exitCode ?? 'null'}).`,
      'O servidor local de callback precisa ficar ativo até o navegador voltar (ex.: http://127.0.0.1:1455/auth/callback).',
      'Peça o login de novo e conclua no navegador sem fechar/Parar a execução.',
      output ? `\n${output.slice(-2000)}` : '',
    ].join('\n'),
    runId: `login-${request.target}-${orderId.slice(0, 8)}`,
    agentId: null,
  };
}
