import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createSessionWorktree,
  ensureSessionWorktree,
  inspectSessionWorktree,
  isWorktreeOnDisk,
  removeSessionWorktree,
} from './git-worktrees.js';

const execFileAsync = promisify(execFile);

describe('git-worktrees', () => {
  let temp = '';
  let repo = '';
  let root = '';

  async function git(cwd: string, ...args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      windowsHide: true,
    });
    return stdout.trim();
  }

  function create(sessionId: string, repoPath = repo) {
    return createSessionWorktree({
      root,
      repoPath,
      sessionId,
      title: 'Sessão 2',
    });
  }

  beforeEach(async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'da-worktrees-'));
    repo = path.join(temp, 'repo');
    root = path.join(temp, 'copies');
    await mkdir(path.join(repo, 'apps', 'web'), { recursive: true });
    await git(repo, 'init', '-b', 'master');
    await git(repo, 'config', 'user.email', 'test@example.com');
    await git(repo, 'config', 'user.name', 'Test');
    await git(repo, 'config', 'core.autocrlf', 'false');
    await writeFile(path.join(repo, 'a.txt'), 'base\n');
    await writeFile(path.join(repo, 'apps', 'web', 'b.txt'), 'base\n');
    await git(repo, 'add', '.');
    await git(repo, 'commit', '-m', 'init');
  });

  afterEach(async () => {
    await rm(temp, { recursive: true, force: true, maxRetries: 5 });
  });

  it('cria cópias independentes a partir do commit, sem tocar no projeto', async () => {
    await writeFile(path.join(repo, 'a.txt'), 'sem commit\n');
    const [one, two] = await Promise.all([
      create('aaaa1111-0'),
      create('bbbb2222-0'),
    ]);

    expect(one.branch).toBe('da/sessao-2-aaaa');
    expect(two.branch).not.toBe(one.branch);
    expect(one.uncommittedAtCreation).toBe(1);

    await writeFile(path.join(one.cwd, 'a.txt'), 'um\n');
    expect(await readFile(path.join(two.cwd, 'a.txt'), 'utf8')).toBe('base\n');
    expect(await readFile(path.join(repo, 'a.txt'), 'utf8')).toBe(
      'sem commit\n',
    );
  });

  it('projeto em subpasta do repositório executa na mesma subpasta', async () => {
    const worktree = await create(
      'aaaa1111-0',
      path.join(repo, 'apps', 'web'),
    );
    expect(existsSync(path.join(worktree.cwd, 'b.txt'))).toBe(true);
    expect(worktree.cwd).not.toBe(worktree.path);
  });

  it('recusa repositório sem commit', async () => {
    const empty = path.join(temp, 'vazio');
    await mkdir(empty);
    await git(empty, 'init');
    await expect(create('aaaa1111-0', empty)).rejects.toThrow(
      /primeiro commit/,
    );
  });

  it('remove guardando arquivos e commits que só existiam na cópia', async () => {
    const worktree = await create('aaaa1111-0');
    await git(worktree.cwd, 'commit', '--allow-empty', '-m', 'só aqui');
    await writeFile(path.join(worktree.cwd, 'novo.txt'), 'novo');
    expect(await inspectSessionWorktree(worktree)).toEqual({
      files: 1,
      commits: 1,
    });

    const { recoveryRefs } = await removeSessionWorktree(root, worktree);

    expect(existsSync(worktree.path)).toBe(false);
    expect(await git(repo, 'branch', '--list', worktree.branch)).toBe('');
    expect(await git(repo, 'show', `${recoveryRefs[0]}:novo.txt`)).toBe('novo');
  });

  it('commit já mesclado não conta como trabalho pendente', async () => {
    const worktree = await create('aaaa1111-0');
    await git(worktree.cwd, 'commit', '--allow-empty', '-m', 'feito');
    await git(repo, 'merge', worktree.branch);
    expect((await inspectSessionWorktree(worktree)).commits).toBe(0);
  });

  it('recria a cópia se a pasta foi apagada à mão', async () => {
    const worktree = await create('aaaa1111-0');
    await rm(worktree.path, { recursive: true, force: true });
    await ensureSessionWorktree(worktree);
    expect(await isWorktreeOnDisk(worktree)).toBe(true);
  });

  it('nunca apaga pasta fora da área de cópias', async () => {
    const worktree = await create('aaaa1111-0');
    await expect(
      removeSessionWorktree(root, { ...worktree, path: repo }),
    ).rejects.toThrow(/fora da área/);
    expect(existsSync(path.join(repo, 'a.txt'))).toBe(true);
  });
});
