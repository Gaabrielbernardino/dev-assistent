import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Roda `work` com um index git descartável, semeado com o index real (reaproveita
 * o cache de stat, então `add -A` fica rápido). O index do usuário nunca é tocado:
 * o stage dele fica intacto e snapshots simultâneos não disputam `index.lock`.
 */
export async function withTemporaryIndex<T>(
  cwd: string,
  work: (env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T> {
  const tmpIndex = path.join(os.tmpdir(), `dev-assistent-index-${randomUUID()}`);
  try {
    const realIndex = await execFileAsync(
      'git',
      ['rev-parse', '--git-path', 'index'],
      { cwd, windowsHide: true },
    )
      .then(({ stdout }) => stdout.trim())
      .catch(() => '');
    if (realIndex) {
      // Repo recém-criado ainda não tem index: segue com um vazio.
      await copyFile(path.resolve(cwd, realIndex), tmpIndex).catch(
        () => undefined,
      );
    }
    return await work({ GIT_INDEX_FILE: tmpIndex });
  } finally {
    await rm(tmpIndex, { force: true }).catch(() => undefined);
  }
}
