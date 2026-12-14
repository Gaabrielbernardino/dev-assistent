import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  captureWorktreeTree,
  listChangedFilesBetween,
} from './git-changes.js';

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
  const root = await mkdtemp(path.join(os.tmpdir(), 'git-changes-'));
  repos.push(root);
  await git(root, ['init']);
  await git(root, ['config', 'user.email', 'test@example.com']);
  await git(root, ['config', 'user.name', 'Test']);
  await writeFile(path.join(root, 'README.md'), 'base\n', 'utf8');
  await writeFile(path.join(root, '.gitignore'), '.env\nnode_modules/\n', 'utf8');
  await git(root, ['add', 'README.md', '.gitignore']);
  await git(root, ['commit', '-m', 'init']);
  return root;
}

afterEach(async () => {
  const pending = repos.splice(0, repos.length);
  await Promise.all(pending.map((dir) => removeTempDir(dir)));
}, CLEANUP_HOOK_TIMEOUT_MS);

describe('captureWorktreeTree / listChangedFilesBetween', () => {
  it(
    'detecta edição em .env ignorado pelo gitignore',
    async () => {
      const root = await initRepo();
      await writeFile(path.join(root, '.env'), 'EXAMPLE=""\n', 'utf8');

      const before = await captureWorktreeTree(root);
      expect(before).toBeTruthy();

      await writeFile(path.join(root, '.env'), 'EXAMPLE="gone"\n', 'utf8');
      const after = await captureWorktreeTree(root);
      expect(after).toBeTruthy();
      expect(after).not.toBe(before);

      const files = await listChangedFilesBetween(root, before!, after!);
      expect(files).toEqual([
        expect.objectContaining({
          path: '.env',
          status: 'modified',
        }),
      ]);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    'detecta criação e remoção de .env ignorado',
    async () => {
      const root = await initRepo();

      const empty = await captureWorktreeTree(root);
      expect(empty).toBeTruthy();

      await writeFile(path.join(root, '.env'), 'FOO=1\n', 'utf8');
      const withEnv = await captureWorktreeTree(root);
      expect(withEnv).toBeTruthy();
      expect(withEnv).not.toBe(empty);

      const added = await listChangedFilesBetween(root, empty!, withEnv!);
      expect(added).toEqual([
        expect.objectContaining({ path: '.env', status: 'added' }),
      ]);

      await rm(path.join(root, '.env'));
      const removed = await captureWorktreeTree(root);
      expect(removed).toBeTruthy();

      const deleted = await listChangedFilesBetween(root, withEnv!, removed!);
      expect(deleted).toEqual([
        expect.objectContaining({ path: '.env', status: 'deleted' }),
      ]);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    'não engole arquivos dentro de pastas ignoradas (node_modules/)',
    async () => {
      const root = await initRepo();
      await mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true });
      await writeFile(
        path.join(root, 'node_modules', 'pkg', 'index.js'),
        'module.exports = 1\n',
        'utf8',
      );

      const before = await captureWorktreeTree(root);
      await writeFile(
        path.join(root, 'node_modules', 'pkg', 'index.js'),
        'module.exports = 2\n',
        'utf8',
      );
      const after = await captureWorktreeTree(root);

      expect(before).toBeTruthy();
      expect(after).toBe(before);

      const files = await listChangedFilesBetween(root, before!, after!);
      expect(files).toEqual([]);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    'ainda detecta mudança em arquivo tracked',
    async () => {
      const root = await initRepo();
      const before = await captureWorktreeTree(root);
      await writeFile(path.join(root, 'README.md'), 'changed\n', 'utf8');
      const after = await captureWorktreeTree(root);

      const files = await listChangedFilesBetween(root, before!, after!);
      expect(files).toEqual([
        expect.objectContaining({ path: 'README.md', status: 'modified' }),
      ]);
    },
    GIT_TEST_TIMEOUT_MS,
  );
});
