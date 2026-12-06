import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorkSession } from './work-session.types.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DEV_ASSISTENT_DATA_DIR
  ? path.resolve(process.env.DEV_ASSISTENT_DATA_DIR)
  : path.resolve(moduleDir, '../../../data');
const dataFile = path.join(dataDir, 'work-sessions.json');

export class WorkSessionsStore {
  async readAll(): Promise<WorkSession[]> {
    try {
      const raw = await readFile(dataFile, 'utf8');
      const parsed = JSON.parse(raw) as WorkSession[];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return [];
      throw error;
    }
  }

  async writeAll(sessions: WorkSession[]): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, JSON.stringify(sessions, null, 2), 'utf8');
  }

  async update(
    mutator: (
      sessions: WorkSession[],
    ) => WorkSession[] | Promise<WorkSession[]>,
  ): Promise<WorkSession[]> {
    const sessions = await this.readAll();
    const next = await mutator(sessions);
    await this.writeAll(next);
    return next;
  }
}
