import { spawn } from 'node:child_process';
import type { SpawnableCli } from './spawnable-cli.js';
import { envForSpawnable } from './spawnable-cli.js';

export type SilentExecResult = {
  code: number | null;
  stdout: string;
  stderr: string;
};

/**
 * Exec silencioso no Windows (CREATE_NO_WINDOW via windowsHide).
 * Preferir isto a execFile para CLIs console (claude/codex/where/powershell).
 */
export function silentExecFile(
  command: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    maxBuffer?: number;
  },
): Promise<SilentExecResult> {
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const maxBuffer = options?.maxBuffer ?? 2_000_000;
  const spawnable: SpawnableCli = { command, args };
  const env = envForSpawnable(spawnable, {
    NO_COLOR: '1',
    TERM: 'dumb',
    ...options?.env,
  });

  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: options?.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      finish(1);
      return;
    }

    const onChunk = (
      target: 'stdout' | 'stderr',
      chunk: Buffer | string,
    ) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      if (target === 'stdout') {
        if (stdout.length < maxBuffer) stdout += text;
      } else if (stderr.length < maxBuffer) {
        stderr += text;
      }
    };

    child.stdout?.on('data', (chunk) => onChunk('stdout', chunk));
    child.stderr?.on('data', (chunk) => onChunk('stderr', chunk));
    child.on('error', () => finish(1));
    child.on('close', (code) => finish(code));

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(codeOrNull(child.exitCode) ?? 1);
    }, timeoutMs);
    child.on('close', () => clearTimeout(timer));
  });
}

function codeOrNull(code: number | null | undefined): number | null {
  return typeof code === 'number' ? code : null;
}

export function silentExecSpawnable(
  spawnable: SpawnableCli,
  options?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    maxBuffer?: number;
  },
): Promise<SilentExecResult> {
  return silentExecFile(spawnable.command, spawnable.args, options);
}
