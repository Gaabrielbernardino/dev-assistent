import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import type { WorkSession } from './work-session.types.js';

function dataFilePath(): string {
  return path.join(resolveDataDir(), 'work-sessions.json');
}

export class WorkSessionsStore {
  async readAll(): Promise<WorkSession[]> {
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
    await mkdir(resolveDataDir(), { recursive: true });
    await writeFile(
      dataFilePath(),
      JSON.stringify(sessions, null, 2),
      'utf8',
    );
  }

  async update(
    mutator: (sessions: WorkSession[]) => WorkSession[] | Promise<WorkSession[]>,
  ): Promise<WorkSession[]> {
    const sessions = await this.readAll();
    const next = await mutator(sessions);
    await this.writeAll(next);
    return next;
  }
}
