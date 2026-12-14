import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  applyConflictChoices,
  getConflictStatus,
  parseConflictMarkers,
  resolveConflictFile,
  safeRepoRelativePath,
} from './git-conflicts.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

const temps: string[] = [];

afterEach(async () => {
  for (const root of temps.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('parseConflictMarkers', () => {
  it('separa texto e hunks', () => {
    const content = [
      'header',
      '<<<<<<< HEAD',
      'local',
      '=======',
      'remote',
      '>>>>>>> origin/main',
      'footer',
    ].join('\n');
    const parsed = parseConflictMarkers(content);
    expect(parsed.conflictCount).toBe(1);
    expect(parsed.segments).toHaveLength(3);
    expect(parsed.segments[0]).toEqual({ kind: 'text', text: 'header' });
    expect(parsed.segments[1]).toMatchObject({
      kind: 'conflict',
      id: 1,
      ours: 'local',
      theirs: 'remote',
      oursLabel: 'HEAD',
      theirsLabel: 'origin/main',
    });
    expect(parsed.segments[2]).toEqual({ kind: 'text', text: 'footer' });
  });

  it('aplica escolhas ours/theirs/both', () => {
    const { segments } = parseConflictMarkers(
      ['<<<<<<< HEAD', 'A', '=======', 'B', '>>>>>>> x'].join('\n'),
    );
    expect(applyConflictChoices(segments, { '1': 'ours' })).toBe('A');
    expect(applyConflictChoices(segments, { '1': 'theirs' })).toBe('B');
    expect(applyConflictChoices(segments, { '1': 'both' })).toBe('A\nB');
  });
});

describe('safeRepoRelativePath', () => {
  it('bloqueia traversal e path absoluto', () => {
    expect(safeRepoRelativePath('/tmp/repo', '../x')).toBeNull();
    expect(safeRepoRelativePath('/tmp/repo', '/etc/passwd')).toBeNull();
    expect(safeRepoRelativePath('/tmp/repo', 'src/a.ts')).toBe('src/a.ts');
  });
});

describe('resolveConflictFile', () => {
  it(
    'resolve por blocos e faz stage',
    async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'git-conflict-'));
      temps.push(root);
      await git(root, ['init', '-b', 'main']);
      await git(root, ['config', 'user.email', 't@example.com']);
      await git(root, ['config', 'user.name', 'T']);
      await writeFile(path.join(root, 'f.txt'), 'base\n', 'utf8');
      await git(root, ['add', 'f.txt']);
      await git(root, ['commit', '-m', 'base']);

      // Simula arquivo com marcadores + index unmerged via merge artificial:
      // cria branch, diverge, merge para gerar conflito real.
      await git(root, ['checkout', '-b', 'feature']);
      await writeFile(path.join(root, 'f.txt'), 'feature\n', 'utf8');
      await git(root, ['add', 'f.txt']);
      await git(root, ['commit', '-m', 'feature']);

      await git(root, ['checkout', 'main']);
      await writeFile(path.join(root, 'f.txt'), 'mainline\n', 'utf8');
      await git(root, ['add', 'f.txt']);
      await git(root, ['commit', '-m', 'main']);

      try {
        await git(root, ['merge', 'feature']);
      } catch {
        // conflito esperado
      }

      const status = await getConflictStatus(root);
      expect(status.files.some((f) => f.path === 'f.txt')).toBe(true);

      const resolved = await resolveConflictFile(root, 'f.txt', {
        blockChoices: { '1': 'ours' },
      });
      expect(resolved.ok).toBe(true);
      const text = await readFile(path.join(root, 'f.txt'), 'utf8');
      expect(text).toContain('mainline');
      expect(text).not.toContain('<<<<<<<');

      const after = await getConflictStatus(root);
      expect(after.files.find((f) => f.path === 'f.txt')).toBeUndefined();
    },
    60_000,
  );
});
