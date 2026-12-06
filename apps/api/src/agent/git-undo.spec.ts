import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, writeFile, readFile, rm, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  captureUndoBaseline,
  restoreUndoBaseline,
  MAX_UNDO_FILE_CHANGES,
} from './git-undo.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

async function initRepo() {
  const root = await import('node:fs/promises').then((fs) =>
    fs.mkdtemp(path.join(os.tmpdir(), 'undo-safe-')),
  );
  await git(root, ['init']);
  await git(root, ['config', 'user.email', 'test@example.com']);
  await git(root, ['config', 'user.name', 'Test']);
  await writeFile(path.join(root, 'README.md'), 'base\n', 'utf8');
  await git(root, ['add', 'README.md']);
  await git(root, ['commit', '-m', 'init']);
  return root;
}

const repos: string[] = [];

afterEach(async () => {
  for (const root of repos.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('git-undo safety', () => {
  it('desfaz só a mudança do pedido e preserva arquivo anterior', async () => {
    const root = await initRepo();
    repos.push(root);

    await writeFile(path.join(root, 'keep.txt'), 'from-earlier-run\n', 'utf8');
    const baseline = await captureUndoBaseline(root);
    expect(baseline).toBeTruthy();

    await writeFile(path.join(root, 'keep.txt'), 'from-earlier-run\n', 'utf8');
    await writeFile(path.join(root, 'new-from-task.txt'), 'task\n', 'utf8');
    await writeFile(path.join(root, 'README.md'), 'base\nedited-by-task\n', 'utf8');

    const result = await restoreUndoBaseline(root, baseline!, {
      orderId: 'order-1',
    });
    expect(result.ok).toBe(true);
    expect(result.recoveryRef).toMatch(/^refs\/dev-assistent\/pre-undo\//);

    const normalize = (text: string) => text.replace(/\r\n/g, '\n');
    expect(normalize(await readFile(path.join(root, 'keep.txt'), 'utf8'))).toBe(
      'from-earlier-run\n',
    );
    expect(normalize(await readFile(path.join(root, 'README.md'), 'utf8'))).toBe(
      'base\n',
    );
    await expect(access(path.join(root, 'new-from-task.txt'))).rejects.toThrow();
  });

  it('não apaga apps/data no desfazer', async () => {
    const root = await initRepo();
    repos.push(root);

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
  });

  it('recusa se o snapshot for inválido (nada muda)', async () => {
    const root = await initRepo();
    repos.push(root);
    await writeFile(path.join(root, 'a.txt'), '1\n', 'utf8');

    const result = await restoreUndoBaseline(root, 'deadbeef'.repeat(5), {
      orderId: 'bad',
    });
    expect(result.ok).toBe(false);
    expect(await readFile(path.join(root, 'a.txt'), 'utf8')).toBe('1\n');
  });

  it('expõe limite de arquivos', () => {
    expect(MAX_UNDO_FILE_CHANGES).toBeGreaterThan(10);
  });
});
