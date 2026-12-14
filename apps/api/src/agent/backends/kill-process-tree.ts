import { spawn } from 'node:child_process';
import path from 'node:path';

/** Grace period after soft kill before force-kill + settle. */
export const FORCE_EXIT_AFTER_KILL_MS = 8_000;

function windowsTaskkillPath(): string {
  return path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'taskkill.exe',
  );
}

/**
 * Mata o processo e descendentes.
 * No Windows, `ChildProcess.kill` não derruba Bash/curl filhos do CLI —
 * a árvore continua e o `close` do parent pode nunca disparar (solicitação preso).
 */
export function killProcessTree(
  pid: number | undefined,
  signal: NodeJS.Signals = 'SIGTERM',
): void {
  if (!pid || pid <= 0) return;

  if (process.platform === 'win32') {
    try {
      const child = spawn(
        windowsTaskkillPath(),
        ['/F', '/T', '/PID', String(pid)],
        {
          stdio: 'ignore',
          windowsHide: true,
          detached: true,
        },
      );
      child.once('error', () => {
        // best-effort
      });
      child.unref();
    } catch {
      // best-effort
    }
    return;
  }

  const force = signal === 'SIGKILL';
  try {
    // Grupo negativo: cobre filhos se o CLI compartilhou o process group.
    process.kill(-pid, force ? 'SIGKILL' : signal);
  } catch {
    try {
      process.kill(pid, force ? 'SIGKILL' : signal);
    } catch {
      // já morto
    }
  }
}
