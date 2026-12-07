import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  parseGitInput,
  runGitAction,
  validateGitArgv,
} from './git-runner.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

async function initRepo() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'git-runner-'));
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

describe('git-runner', () => {
  it('aceita subcomandos comuns incluindo mutações', () => {
    expect(validateGitArgv(['status', '--short']).ok).toBe(true);
    expect(validateGitArgv(['push', 'origin', 'main']).ok).toBe(true);
    expect(validateGitArgv(['add', '-A']).ok).toBe(true);
    expect(validateGitArgv(['remote', '-v']).ok).toBe(true);
    expect(validateGitArgv(['reset', '--hard']).ok).toBe(true);
    expect(validateGitArgv(['']).ok).toBe(false);
  });

  it('parseia atalho e prefixo git', () => {
    const a = parseGitInput('status');
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.argv[0]).toBe('status');

    const b = parseGitInput('git log -n 5');
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.argv).toEqual(['log', '-n', '5']);
  });

  it(
    'executa status no repo',
    async () => {
      const root = await initRepo();
      repos.push(root);
      const result = await runGitAction(root, 'status');
      expect(result.ok).toBe(true);
      expect(result.stdout).toMatch(/## main/);
    },
    20_000,
  );
});
