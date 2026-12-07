import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import os from 'node:os';
import {
  LOGIN_BY_TARGET,
  type CliLoginTarget,
  type CliLoginRequest,
} from './cli-login.js';
import { resolveBackendExecutable } from './cli-status.js';
import { resolveBin } from './cli-process.js';
import { createUserActionOpener } from './open-user-action.js';
import { toSpawnableCli } from './spawnable-cli.js';

export type DeskLoginPhase =
  | 'idle'
  | 'starting'
  | 'awaiting_browser'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type DeskLoginStatus = {
  target: CliLoginTarget;
  label: string;
  phase: DeskLoginPhase;
  detail: string | null;
  openedUrl: string | null;
  startedAt: string | null;
  finishedAt: string | null;
};

type Session = {
  child: ChildProcessWithoutNullStreams;
  status: DeskLoginStatus;
  timeout: ReturnType<typeof setTimeout>;
};

const LOGIN_MAX_MS = 15 * 60_000;
const OPEN_WAIT_MS = 12_000;

const sessions = new Map<CliLoginTarget, Session>();
/** Último resultado após o processo sair (para o poll da UI). */
const lastResults = new Map<CliLoginTarget, DeskLoginStatus>();

function loginEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  delete env.CI;
  return env;
}

function idleStatus(target: CliLoginTarget): DeskLoginStatus {
  const req = LOGIN_BY_TARGET[target];
  return {
    target,
    label: req.label,
    phase: 'idle',
    detail: null,
    openedUrl: null,
    startedAt: null,
    finishedAt: null,
  };
}

export function isCliLoginTarget(id: string): id is CliLoginTarget {
  return id === 'codex' || id === 'claude-code' || id === 'antigravity';
}

export function getDeskLoginStatus(target: CliLoginTarget): DeskLoginStatus {
  return (
    sessions.get(target)?.status ??
    lastResults.get(target) ??
    idleStatus(target)
  );
}

export function cancelDeskCliLogin(target: CliLoginTarget): DeskLoginStatus {
  const session = sessions.get(target);
  if (!session) return idleStatus(target);
  clearTimeout(session.timeout);
  try {
    session.child.kill('SIGTERM');
  } catch {
    // ignore
  }
  session.status = {
    ...session.status,
    phase: 'cancelled',
    detail: 'Login cancelado.',
    finishedAt: new Date().toISOString(),
  };
  sessions.delete(target);
  return session.status;
}

function finishSession(
  target: CliLoginTarget,
  phase: Extract<DeskLoginPhase, 'succeeded' | 'failed' | 'cancelled'>,
  detail: string,
) {
  const session = sessions.get(target);
  if (!session) return;
  clearTimeout(session.timeout);
  const done: DeskLoginStatus = {
    ...session.status,
    phase,
    detail,
    finishedAt: new Date().toISOString(),
  };
  session.status = done;
  lastResults.set(target, done);
  sessions.delete(target);
}

/**
 * Login CLI direto da mesa (sem pedido/order).
 * Abre o browser assim que a URL aparece e mantém o processo vivo
 * até o OAuth concluir. A 1ª resposta HTTP espera a URL (~12s).
 */
export async function startDeskCliLogin(
  target: CliLoginTarget,
): Promise<DeskLoginStatus> {
  const existing = sessions.get(target);
  if (existing) {
    return existing.status;
  }
  lastResults.delete(target);

  const request: CliLoginRequest = LOGIN_BY_TARGET[target];
  const resolved =
    (await resolveBackendExecutable(request.target)) ||
    resolveBin(request.binEnvKeys, request.defaultBin);

  const startedAt = new Date().toISOString();
  const status: DeskLoginStatus = {
    target,
    label: request.label,
    phase: 'starting',
    detail: `${resolved} ${request.args.join(' ')}`.trim(),
    openedUrl: null,
    startedAt,
    finishedAt: null,
  };

  // Antigravity: sem TTY não imprime URL OAuth. Abre console visível para
  // o próprio `agy` iniciar o Google sign-in (abre o browser).
  if (target === 'antigravity') {
    try {
      const spawnable = toSpawnableCli(resolved, []);
      if (process.platform === 'win32') {
        const starter = spawn(
          process.env.ComSpec || 'cmd.exe',
          [
            '/c',
            'start',
            'Dev Assistant — login Antigravity',
            '/D',
            os.homedir(),
            spawnable.command,
            ...spawnable.args,
          ],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
            env: loginEnv(),
          },
        );
        starter.unref();
      } else {
        const child = spawn(spawnable.command, spawnable.args, {
          cwd: os.homedir(),
          env: loginEnv(),
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      }
      const waiting: DeskLoginStatus = {
        ...status,
        phase: 'awaiting_browser',
        detail:
          'Janela do agy aberta — conclua o Google sign-in lá. Depois volte e clique Atualizar.',
      };
      lastResults.set(target, waiting);
      return waiting;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Falha ao iniciar login';
      return {
        ...status,
        phase: 'failed',
        detail: message,
        finishedAt: new Date().toISOString(),
      };
    }
  }

  const spawnable = toSpawnableCli(resolved, request.args);
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(spawnable.command, spawnable.args, {
      cwd: os.homedir(),
      env: loginEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao iniciar login';
    return {
      ...status,
      phase: 'failed',
      detail: message,
      finishedAt: new Date().toISOString(),
    };
  }

  const timeout = setTimeout(() => {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }, LOGIN_MAX_MS);

  const session: Session = { child, status, timeout };
  sessions.set(target, session);

  const userActions = createUserActionOpener();
  const chunks: string[] = [];
  let buffer = '';

  const onChunk = (chunk: string) => {
    chunks.push(chunk);
    buffer += chunk;
    // Acumula: a URL do Claude às vezes chega em outro chunk que "Opening browser".
    const opened = userActions.openFromText(buffer);
    if (opened.length > 0 && !session.status.openedUrl) {
      session.status = {
        ...session.status,
        phase: 'awaiting_browser',
        openedUrl: opened[0] ?? null,
        detail: 'Navegador aberto — conclua o login e volte à mesa.',
      };
      return;
    }
    // Guarda URL mesmo se o open local falhar (UI pode abrir no browser do usuário).
    if (!session.status.openedUrl) {
      const match = buffer.match(
        /https:\/\/claude\.ai\/oauth\/authorize\?[^\s\]\)"'<>`]+/i,
      );
      if (match?.[0]) {
        const url = match[0].replace(/[.,;:!?)]+$/g, '');
        const forced = userActions.openFromText(url);
        session.status = {
          ...session.status,
          phase: 'awaiting_browser',
          openedUrl: forced[0] ?? url,
          detail: 'Abra/conclua o login no navegador.',
        };
      }
    }
  };

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (c: string) => onChunk(c));
  child.stderr.on('data', (c: string) => onChunk(c));

  child.on('error', () => {
    finishSession(target, 'failed', 'Processo de login falhou ao iniciar.');
  });
  child.on('close', (code) => {
    const still = sessions.get(target);
    if (!still) return;
    userActions.openFromText(chunks.join(''));
    if (code === 0) {
      finishSession(
        target,
        'succeeded',
        `Login do ${request.label} concluído.`,
      );
    } else {
      finishSession(
        target,
        'failed',
        `Login do ${request.label} não concluído (código ${code ?? 'null'}).`,
      );
    }
  });

  const deadline = Date.now() + OPEN_WAIT_MS;
  while (Date.now() < deadline) {
    const current = sessions.get(target);
    if (!current) {
      return getDeskLoginStatus(target);
    }
    // Só libera a HTTP quando temos URL (ou o processo já terminou).
    if (
      current.status.openedUrl ||
      current.status.phase === 'succeeded' ||
      current.status.phase === 'failed'
    ) {
      return current.status;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  const latest = sessions.get(target)?.status ?? status;
  // Última tentativa de achar URL no buffer acumulado.
  if (!latest.openedUrl && buffer) {
    const opened = userActions.openFromText(buffer);
    if (opened[0]) {
      const withUrl: DeskLoginStatus = {
        ...latest,
        phase: 'awaiting_browser',
        openedUrl: opened[0],
        detail: 'Navegador aberto — conclua o login e volte à mesa.',
      };
      const live = sessions.get(target);
      if (live) live.status = withUrl;
      return withUrl;
    }
  }
  if (latest.phase === 'starting' || !latest.openedUrl) {
    const updated: DeskLoginStatus = {
      ...latest,
      phase: 'awaiting_browser',
      detail: latest.openedUrl
        ? 'Conclua o login no navegador.'
        : `Login em andamento, mas a URL não apareceu. Tente de novo ou rode o login do ${request.label} no terminal.`,
    };
    const live = sessions.get(target);
    if (live) live.status = updated;
    return updated;
  }
  return latest;
}
