import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import type { WorkSession } from './work-session.types.js';

function dataFilePath(): string {
  return path.join(resolveDataDir(), 'work-sessions.json');
}

export class WorkSessionsStore {
  /** Serializa leituras/escritas para evitar perda sob concorrência. */
  private chain: Promise<unknown> = Promise.resolve();

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async readAll(): Promise<WorkSession[]> {
    return this.enqueue(async () => this.readAllUnlocked());
  }

  private async readAllUnlocked(): Promise<WorkSession[]> {
    try {
      const raw = await readFile(dataFilePath(), 'utf8');
      const parsed = JSON.parse(raw) as WorkSession[];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return [];
      throw error;
    }
  }

  async writeAll(sessions: WorkSession[]): Promise<void> {
    return this.enqueue(async () => this.writeAllUnlocked(sessions));
  }

  private async writeAllUnlocked(sessions: WorkSession[]): Promise<void> {
    const dataFile = dataFilePath();
    await mkdir(resolveDataDir(), { recursive: true });
    const payload = `${JSON.stringify(sessions, null, 2)}\n`;
    const tmp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, payload, 'utf8');
    try {
      // Windows: rename sobre arquivo existente falha — remove antes.
      await unlink(dataFile).catch(() => undefined);
      await rename(tmp, dataFile);
    } catch {
      await copyFile(tmp, dataFile);
      await unlink(tmp).catch(() => undefined);
    }
  }

  async update(
    mutator: (sessions: WorkSession[]) => WorkSession[] | Promise<WorkSession[]>,
  ): Promise<WorkSession[]> {
    return this.enqueue(async () => {
      const sessions = await this.readAllUnlocked();
      const next = await mutator(sessions);
      await this.writeAllUnlocked(next);
      return next;
    });
  }
}
