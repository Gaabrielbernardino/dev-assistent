import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  captureUndoBaseline,
  restoreUndoBaseline,
  MAX_UNDO_FILE_CHANGES,
} from './git-undo.js';

const execFileAsync = promisify(execFile);

const GIT_TEST_TIMEOUT_MS = 60_000;
const CLEANUP_HOOK_TIMEOUT_MS = 30_000;
const WINDOWS_LOCK_ERROR_CODES = new Set([
  'EBUSY',
  'EPERM',
  'ENOTEMPTY',
  'EACCES',
  'EMFILE',
]);
const CLEANUP_RETRY_DELAYS_MS = [100, 250, 500, 1_000, 2_000];

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function removeTempDir(dir: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= CLEANUP_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
      return;
    } catch (err) {
      const code = getErrorCode(err);
      if (code === 'ENOENT') return;
      lastError = err;
      const isRetryable =
        code !== undefined && WINDOWS_LOCK_ERROR_CODES.has(code);
      if (!isRetryable) {
        throw err;
      }
      const delayMs = CLEANUP_RETRY_DELAYS_MS[attempt];
      if (delayMs === undefined) break;
      await sleep(delayMs);
    }
  }

  // No Windows, handles transitórios de git/antivírus em os.tmpdir() podem persistir
  // brevemente após os retries; não falhar o teardown por lock transitório de temp dir.
  if (process.platform === 'win32') {
    const code = getErrorCode(lastError);
    if (code !== undefined && WINDOWS_LOCK_ERROR_CODES.has(code)) {
      return;
    }
  }
  if (lastError) {
    throw lastError;
  }
}

async function git(cwd: string, args: string[]) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

const repos: string[] = [];

async function initRepo() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'undo-safe-'));
  repos.push(root);
  await git(root, ['init']);
  await git(root, ['config', 'user.email', 'test@example.com']);
  await git(root, ['config', 'user.name', 'Test']);
  await writeFile(path.join(root, 'README.md'), 'base\n', 'utf8');
  await git(root, ['add', 'README.md']);
  await git(root, ['commit', '-m', 'init']);
  return root;
}

afterEach(async () => {
  const dirs = repos.splice(0);
  const errors: unknown[] = [];
  for (const root of dirs) {
    try {
      await removeTempDir(root);
    } catch (err) {
      errors.push(err);
    }
  }
  if (errors.length > 0) {
    throw errors[0];
  }
}, CLEANUP_HOOK_TIMEOUT_MS);

describe('git-undo safety', () => {
  it(
    'desfaz só a mudança da solicitação e preserva arquivo anterior',
    async () => {
      const root = await initRepo();

      await writeFile(path.join(root, 'keep.txt'), 'from-earlier-run\n', 'utf8');
      const baseline = await captureUndoBaseline(root);
      expect(baseline).toBeTruthy();

      await writeFile(path.join(root, 'keep.txt'), 'from-earlier-run\n', 'utf8');
      await writeFile(path.join(root, 'new-from-task.txt'), 'task\n', 'utf8');
      await writeFile(
        path.join(root, 'README.md'),
        'base\nedited-by-task\n',
        'utf8',
      );

      const result = await restoreUndoBaseline(root, baseline!, {
        orderId: 'order-1',
      });
      expect(result.ok).toBe(true);
      expect(result.recoveryRef).toMatch(/^refs\/dev-assistent\/pre-undo\//);

      const normalize = (text: string) => text.replace(/\r\n/g, '\n');
      expect(
        normalize(await readFile(path.join(root, 'keep.txt'), 'utf8')),
      ).toBe('from-earlier-run\n');
      expect(
        normalize(await readFile(path.join(root, 'README.md'), 'utf8')),
      ).toBe('base\n');
      await expect(
        access(path.join(root, 'new-from-task.txt')),
      ).rejects.toThrow();
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    'não apaga apps/data no desfazer',
    async () => {
      const root = await initRepo();

      const dataDir = path.join(root, 'apps', 'data');
      await mkdir(dataDir, { recursive: true });
      await writeFile(
        path.join(dataDir, 'orders.json'),
        '[{"id":"hist"}]',
        'utf8',
      );

      const baseline = await captureUndoBaseline(root);
      await writeFile(path.join(root, 'touched.txt'), 'x\n', 'utf8');
      await writeFile(
        path.join(dataDir, 'orders.json'),
        '[{"id":"hist"},{"id":"new"}]',
        'utf8',
      );

      const result = await restoreUndoBaseline(root, baseline!, {
        orderId: 'order-data',
      });
      expect(result.ok).toBe(true);

      const orders = await readFile(path.join(dataDir, 'orders.json'), 'utf8');
      expect(orders).toContain('hist');
      // backup deve existir
      expect(result.summary).toMatch(/Backup de apps\/data|Recuperação/);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    'recusa se o snapshot for inválido (nada muda)',
    async () => {
      const root = await initRepo();
      await writeFile(path.join(root, 'a.txt'), '1\n', 'utf8');

      const result = await restoreUndoBaseline(root, 'deadbeef'.repeat(5), {
        orderId: 'bad',
      });
      expect(result.ok).toBe(false);
      expect(await readFile(path.join(root, 'a.txt'), 'utf8')).toBe('1\n');
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it('expõe limite de arquivos', () => {
    expect(MAX_UNDO_FILE_CHANGES).toBeGreaterThan(10);
  });
});
