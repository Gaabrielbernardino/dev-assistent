import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  formatAttachmentsPromptBlock,
  saveOrderAttachments,
} from './order-attachments.js';

describe('order-attachments', () => {
  let prevDataDir: string | undefined;
  let tempDir: string;

  beforeEach(async () => {
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'desk-attach-'));
    process.env.DEV_ASSISTENT_DATA_DIR = tempDir;
  });

  afterEach(async () => {
    if (prevDataDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
    else process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    await rm(tempDir, { recursive: true, force: true });
  });

  it('grava anexos e monta bloco de prompt', async () => {
    const content = Buffer.from('olá mesa').toString('base64');
    const saved = await saveOrderAttachments('order-1', [
      {
        name: 'nota.txt',
        mimeType: 'text/plain',
        contentBase64: content,
      },
    ]);

    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toBe('nota.txt');
    const disk = await readFile(saved[0]!.path, 'utf8');
    expect(disk).toBe('olá mesa');

    const block = formatAttachmentsPromptBlock(saved);
    expect(block.join('\n')).toContain('nota.txt');
    expect(block.join('\n')).toContain(saved[0]!.path);
  });

  it('bloqueia executáveis', async () => {
    await expect(
      saveOrderAttachments('order-2', [
        {
          name: 'virus.exe',
          contentBase64: Buffer.from('x').toString('base64'),
        },
      ]),
    ).rejects.toThrow(/bloqueado/i);
  });
});
