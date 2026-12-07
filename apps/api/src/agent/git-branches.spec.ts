import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { checkoutGitBranch, listGitBranches } from './git-branches.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

async function initRepo() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'git-branches-'));
  await git(root, ['init', '-b', 'main']);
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

describe('git-branches', () => {
  it(
    'lista branches locais e troca com checkout',
    async () => {
      const root = await initRepo();
      repos.push(root);

      await git(root, ['branch', 'feature-a']);
      const listed = await listGitBranches(root);
      expect(listed.current).toBe('main');
      expect(listed.branches.map((b) => b.name)).toEqual(['feature-a', 'main']);
      expect(listed.dirty).toBe(false);

      const switched = await checkoutGitBranch(root, 'feature-a');
      expect(switched.ok).toBe(true);
      expect(switched.branch).toBe('feature-a');

      const after = await listGitBranches(root);
      expect(after.current).toBe('feature-a');
      expect(after.branches.find((b) => b.name === 'feature-a')?.current).toBe(
        true,
      );
    },
    20_000,
  );

  it('recusa checkout com working tree sujo', async () => {
    const root = await initRepo();
    repos.push(root);
    await git(root, ['branch', 'other']);
    await writeFile(path.join(root, 'dirty.txt'), 'x\n', 'utf8');

    const result = await checkoutGitBranch(root, 'other');
    expect(result.ok).toBe(false);
    expect(result.summary).toMatch(/não commitadas/i);
    expect(result.branch).toBe('main');
  });

  it(
    'cria branch local a partir de remota simulada',
    async () => {
      const bare = await mkdtemp(path.join(os.tmpdir(), 'git-bare-'));
      repos.push(bare);
      await git(bare, ['init', '--bare', '-b', 'main']);

      const root = await initRepo();
      repos.push(root);
      await git(root, ['remote', 'add', 'origin', bare]);
      await git(root, ['push', '-u', 'origin', 'main']);
      await git(root, ['checkout', '-b', 'from-cloud']);
      await writeFile(path.join(root, 'cloud.txt'), 'cloud\n', 'utf8');
      await git(root, ['add', 'cloud.txt']);
      await git(root, ['commit', '-m', 'cloud']);
      await git(root, ['push', '-u', 'origin', 'from-cloud']);
      await git(root, ['checkout', 'main']);
      await git(root, ['branch', '-D', 'from-cloud']);
      await git(root, ['fetch', 'origin']);

      const listed = await listGitBranches(root);
      const remoteOnly = listed.branches.find((b) => b.name === 'from-cloud');
      expect(remoteOnly?.scope).toBe('remote');
      expect(remoteOnly?.remoteRef).toBe('origin/from-cloud');

      const checked = await checkoutGitBranch(root, 'from-cloud');
      expect(checked.ok).toBe(true);
      expect(checked.branch).toBe('from-cloud');
    },
    30_000,
  );
});
