import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  blockedCommandReason,
  runOllamaTool,
  type OllamaToolContext,
} from './ollama-tools.js';

describe('ollama-tools', () => {
  let ctx: OllamaToolContext;

  beforeAll(async () => {
    ctx = {
      root: await mkdtemp(path.join(os.tmpdir(), 'ollama-tools-')),
      readablePaths: [],
      allowCommands: false,
      allowCommit: false,
      maxOutputChars: 1_000,
      signal: new AbortController().signal,
    };
  });

  afterAll(() => rm(ctx.root, { recursive: true, force: true }));

  it('edita preservando CRLF', async () => {
    const file = path.join(ctx.root, 'a.txt');
    await writeFile(file, 'um\r\ndois\r\n');
    await runOllamaTool(
      'edit_file',
      { path: 'a.txt', old_text: 'um\ndois', new_text: 'três\nquatro' },
      ctx,
    );
    expect(await readFile(file, 'utf8')).toBe('três\r\nquatro\r\n');
  });

  it('recusa sair do projeto, mexer no .git e rodar comando desativado', async () => {
    const outside = await runOllamaTool(
      'write_file',
      { path: '../fora.txt', content: 'x' },
      ctx,
    );
    expect(outside).toContain('fora do projeto');
    const git = await runOllamaTool(
      'write_file',
      { path: '.git/config', content: 'x' },
      ctx,
    );
    expect(git).toContain('.git');
    const command = await runOllamaTool('run_command', { command: 'dir' }, ctx);
    expect(command).toContain('desativados');
  });

  it('barra git que exige confirmação', () => {
    expect(blockedCommandReason('git push origin x', true)).toContain('push');
    expect(blockedCommandReason('git -C . commit -m "a"', false)).toContain('commit');
    expect(blockedCommandReason('git commit -m "a"', true)).toBeNull();
    expect(blockedCommandReason('git status', false)).toBeNull();
  });
});
