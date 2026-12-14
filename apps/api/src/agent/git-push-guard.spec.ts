import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  assertSafeToPush,
  isForcePushArgv,
  isPushArgv,
  looksLikeMissingUpstream,
  parseLeftRightCount,
  pushBlockedMessage,
} from './git-push-guard.js';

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

describe('git-push-guard helpers', () => {
  it('parseia ahead/behind', () => {
    expect(parseLeftRightCount('2\t1')).toEqual({ ahead: 2, behind: 1 });
    expect(parseLeftRightCount('0 3')).toEqual({ ahead: 0, behind: 3 });
    expect(parseLeftRightCount('lixo')).toBeNull();
  });

  it('detecta argv de push / force', () => {
    expect(isPushArgv(['push'])).toBe(true);
    expect(isPushArgv(['status'])).toBe(false);
    expect(isForcePushArgv(['push', '--force'])).toBe(true);
    expect(isForcePushArgv(['push', '-f'])).toBe(true);
    expect(isForcePushArgv(['push', '--force-with-lease'])).toBe(true);
    expect(isForcePushArgv(['push', 'origin', 'main'])).toBe(false);
  });

  it('mensagem cita behind / divergência', () => {
    expect(
      pushBlockedMessage({
        branch: 'main',
        upstream: 'origin/main',
        ahead: 0,
        behind: 2,
      }),
    ).toMatch(/2 commit/);
    expect(
      pushBlockedMessage({
        branch: 'main',
        upstream: 'origin/main',
        ahead: 1,
        behind: 2,
      }),
    ).toMatch(/divergiu/i);
  });

  it('reconhece erro de missing upstream', () => {
    expect(
      looksLikeMissingUpstream(
        "fatal: The current branch main has no upstream branch.",
      ),
    ).toBe(true);
    expect(
      looksLikeMissingUpstream(
        '! [rejected] non-fast-forward',
      ),
    ).toBe(false);
  });
});

describe('assertSafeToPush', () => {
  it(
    'bloqueia quando local está atrás da remote',
    async () => {
      const remote = await mkdtemp(path.join(os.tmpdir(), 'push-remote-'));
      const local = await mkdtemp(path.join(os.tmpdir(), 'push-local-'));
      temps.push(remote, local);

      await git(remote, ['init', '--bare', '-b', 'main']);

      await git(local, ['init', '-b', 'main']);
      await git(local, ['config', 'user.email', 'test@example.com']);
      await git(local, ['config', 'user.name', 'Test']);
      await writeFile(path.join(local, 'a.txt'), 'a\n', 'utf8');
      await git(local, ['add', 'a.txt']);
      await git(local, ['commit', '-m', 'base']);
      await git(local, ['remote', 'add', 'origin', remote]);
      await git(local, ['push', '-u', 'origin', 'main']);

      // Clone separado avança a remote
      const other = await mkdtemp(path.join(os.tmpdir(), 'push-other-'));
      temps.push(other);
      await execFileAsync('git', ['clone', remote, other], {
        windowsHide: true,
      });
      await git(other, ['config', 'user.email', 'test@example.com']);
      await git(other, ['config', 'user.name', 'Test']);
      await writeFile(path.join(other, 'b.txt'), 'b\n', 'utf8');
      await git(other, ['add', 'b.txt']);
      await git(other, ['commit', '-m', 'remote ahead']);
      await git(other, ['push']);

      // Local faz commit próprio sem puxar → atrás (ou divergente)
      await writeFile(path.join(local, 'c.txt'), 'c\n', 'utf8');
      await git(local, ['add', 'c.txt']);
      await git(local, ['commit', '-m', 'local only']);

      const check = await assertSafeToPush(local);
      expect(check.ok).toBe(false);
      if (!check.ok) {
        expect(check.reason).toMatch(/bloqueado|atrás|diverg/i);
        expect(check.behind ?? 0).toBeGreaterThan(0);
      }
    },
    60_000,
  );

  it(
    'permite push quando só está à frente',
    async () => {
      const remote = await mkdtemp(path.join(os.tmpdir(), 'push-ok-remote-'));
      const local = await mkdtemp(path.join(os.tmpdir(), 'push-ok-local-'));
      temps.push(remote, local);

      await git(remote, ['init', '--bare', '-b', 'main']);
      await git(local, ['init', '-b', 'main']);
      await git(local, ['config', 'user.email', 'test@example.com']);
      await git(local, ['config', 'user.name', 'Test']);
      await writeFile(path.join(local, 'a.txt'), 'a\n', 'utf8');
      await git(local, ['add', 'a.txt']);
      await git(local, ['commit', '-m', 'base']);
      await git(local, ['remote', 'add', 'origin', remote]);
      await git(local, ['push', '-u', 'origin', 'main']);

      await writeFile(path.join(local, 'd.txt'), 'd\n', 'utf8');
      await git(local, ['add', 'd.txt']);
      await git(local, ['commit', '-m', 'ahead only']);

      const check = await assertSafeToPush(local);
      expect(check.ok).toBe(true);
      if (check.ok) {
        expect(check.behind).toBe(0);
        expect(check.ahead).toBeGreaterThan(0);
      }
    },
    60_000,
  );
});
