import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { WorktreeService } from './worktree.service.js';

const execFileAsync = promisify(execFile);

async function initRepo(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'da-wt-'));
  await execFileAsync('git', ['init'], { cwd: root, windowsHide: true });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: root,
    windowsHide: true,
  });
  await execFileAsync('git', ['config', 'user.name', 'Test'], {
    cwd: root,
    windowsHide: true,
  });
  await writeFile(path.join(root, 'README.md'), '# demo\n', 'utf8');
  await execFileAsync('git', ['add', '.'], { cwd: root, windowsHide: true });
  await execFileAsync('git', ['commit', '-m', 'init'], {
    cwd: root,
    windowsHide: true,
  });
  // branch default pode ser master — ok
  return root;
}

describe('WorktreeService', () => {
  const service = new WorktreeService();
  const roots: string[] = [];

  afterEach(async () => {
    // cleanup best-effort (Windows locks)
    roots.length = 0;
  });

  it('cria worktree + branch da/', async () => {
    const root = await initRepo();
    roots.push(root);
    const created = await service.createWorkerWorktree({
      projectLocalPath: root,
      titleOrSlug: 'Meter API',
    });
    expect(created.branch).toBe('da/meter-api');
    expect(created.worktreePath).toContain(path.join('.da', 'worktrees'));
    const { stdout } = await execFileAsync(
      'git',
      ['-C', created.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD'],
      { windowsHide: true },
    );
    expect(stdout.trim()).toBe('da/meter-api');
  });

  it('recusa remover dirty sem force', async () => {
    const root = await initRepo();
    roots.push(root);
    const created = await service.createWorkerWorktree({
      projectLocalPath: root,
      titleOrSlug: 'Dirty test',
    });
    await writeFile(
      path.join(created.worktreePath, 'dirty.txt'),
      'x',
      'utf8',
    );
    const result = await service.removeWorkerWorktree({
      projectLocalPath: root,
      worktreePath: created.worktreePath,
      force: false,
    });
    expect(result.status).toBe('dirty_needs_confirmation');
  });

  it('remove com force', async () => {
    const root = await initRepo();
    roots.push(root);
    const created = await service.createWorkerWorktree({
      projectLocalPath: root,
      titleOrSlug: 'Force remove',
    });
    await mkdir(path.join(created.worktreePath, 'extra'), { recursive: true });
    await writeFile(
      path.join(created.worktreePath, 'extra', 'a.txt'),
      '1',
      'utf8',
    );
    const result = await service.removeWorkerWorktree({
      projectLocalPath: root,
      worktreePath: created.worktreePath,
      force: true,
    });
    expect(result.status).toBe('removed');
  });
});
