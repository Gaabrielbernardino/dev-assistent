import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listProjectTooling } from './project-tooling.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('listProjectTooling', () => {
  it('lista MCPs e skills do projeto sem vazar env', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'project-tooling-'));
    roots.push(root);

    await mkdir(path.join(root, '.cursor'), { recursive: true });
    await writeFile(
      path.join(root, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          mage: {
            url: 'https://mcp.mage.space/mcp',
            headers: { Authorization: 'secret' },
            env: { TOKEN: 'leak' },
          },
          local: {
            command: 'npx',
            args: ['@playwright/mcp@latest'],
            env: { KEY: 'nope' },
          },
        },
      }),
      'utf8',
    );

    await mkdir(path.join(root, '.cursor', 'skills', 'demo-skill'), {
      recursive: true,
    });
    await writeFile(
      path.join(root, '.cursor', 'skills', 'demo-skill', 'SKILL.md'),
      `---
name: demo-skill
description: Skill de demonstração
---

# Demo Skill

Faz algo útil.
`,
      'utf8',
    );

    const result = await listProjectTooling(root);
    expect(result.sources).toEqual(
      expect.arrayContaining(['.cursor/mcp.json', '.cursor/skills']),
    );
    const projectMcps = result.mcps.filter((item) => item.scope === 'project');
    expect(projectMcps.map((item) => item.id).sort()).toEqual([
      'local',
      'mage',
    ]);
    expect(projectMcps.find((item) => item.id === 'mage')).toMatchObject({
      transport: 'url',
      detail: 'mcp.mage.space',
      source: '.cursor/mcp.json',
      scope: 'project',
    });
    expect(JSON.stringify(projectMcps)).not.toMatch(
      /secret|leak|nope|"TOKEN"|"KEY"/i,
    );

    const demo = result.skills.find((item) => item.id === 'demo-skill');
    expect(demo).toMatchObject({
      id: 'demo-skill',
      name: 'demo-skill',
      description: 'Skill de demonstração',
      path: '.cursor/skills/demo-skill/SKILL.md',
      scope: 'project',
    });
    expect(demo?.absPath).toMatch(/demo-skill[/\\]SKILL\.md$/i);
  });

  it('inclui skills do usuário em ~/.cursor/skills (ex.: impeccable)', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'project-tooling-user-'));
    roots.push(root);
    const result = await listProjectTooling(root);
    const impeccable = result.skills.find(
      (item) => item.id.toLowerCase() === 'impeccable',
    );
    // Só valida se a máquina tiver a skill instalada no home do usuário
    if (impeccable) {
      expect(impeccable.scope).toBe('user');
      expect(impeccable.path).toMatch(/impeccable\/SKILL\.md$/i);
    } else {
      expect(result.skills.every((item) => item.scope === 'user' || item.scope === 'project')).toBe(
        true,
      );
    }
  });

  it('retorna listas vazias de projeto quando não há tooling local', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'project-tooling-empty-'));
    roots.push(root);
    const result = await listProjectTooling(root);
    expect(result.mcps.filter((item) => item.scope === 'project')).toEqual([]);
    expect(result.skills.filter((item) => item.scope === 'project')).toEqual(
      [],
    );
  });
});
