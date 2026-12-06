import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectsService } from './projects.service.js';

const dataDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../data',
);
const dataFile = path.join(dataDir, 'projects.json');

describe('ProjectsService', () => {
  afterEach(async () => {
    await rm(dataFile, { force: true });
  });

  it('creates and lists a project with speakable alias (T2)', async () => {
    const service = new ProjectsService();
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, '[]', 'utf8');

    const created = await service.create({
      name: 'dev-assistent',
      speakableAlias: 'dev assistente',
    });

    expect(created.slug).toBe('dev-assistent');
    expect(created.speakableAlias).toBe('dev assistente');

    const listed = await service.list();
    expect(listed.some((p) => p.slug === 'dev-assistent')).toBe(true);
  });
});
