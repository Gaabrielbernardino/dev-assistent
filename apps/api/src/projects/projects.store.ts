import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import type { Project } from './project.types.js';

function dataFilePath(): string {
  return path.join(resolveDataDir(), 'projects.json');
}

export class ProjectsStore {
  async readAll(): Promise<Project[]> {
    try {
      const raw = await readFile(dataFilePath(), 'utf8');
      const parsed = JSON.parse(raw) as Project[];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async writeAll(projects: Project[]): Promise<void> {
    await mkdir(resolveDataDir(), { recursive: true });
    await writeFile(dataFilePath(), JSON.stringify(projects, null, 2), 'utf8');
  }
}
