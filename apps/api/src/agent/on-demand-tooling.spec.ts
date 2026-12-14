import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectToolingIntent,
  resolveOnDemandTooling,
} from './on-demand-tooling.js';
import type { ProjectMcpInfo, ProjectSkillInfo } from './project-tooling.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

const skill = (
  id: string,
  absPath = `/tmp/${id}/SKILL.md`,
): ProjectSkillInfo => ({
  id,
  name: id,
  description: `Desc ${id}`,
  path: `.cursor/skills/${id}/SKILL.md`,
  absPath,
  scope: 'project',
});

const mcp = (id: string): ProjectMcpInfo => ({
  id,
  transport: 'url',
  detail: 'example.com',
  source: '.cursor/mcp.json',
  scope: 'project',
});

describe('detectToolingIntent', () => {
  it('não pede skills/MCP na solicitação comum', () => {
    const intent = detectToolingIntent(
      'melhorar o login',
      'fez auth ontem',
      [skill('builder-brief')],
      [mcp('browser')],
    );
    expect(intent.wantsSkills).toBe(false);
    expect(intent.wantsMcps).toBe(false);
    expect(intent.matchedSkills).toEqual([]);
    expect(intent.matchedMcps).toEqual([]);
  });

  it('detecta skill pelo nome e MCP pela palavra-chave', () => {
    const intent = detectToolingIntent(
      'usa a skill builder-brief e lista os mcps',
      null,
      [skill('builder-brief')],
      [mcp('browser')],
    );
    expect(intent.wantsSkills).toBe(true);
    expect(intent.matchedSkills.map((s) => s.id)).toEqual(['builder-brief']);
    expect(intent.wantsMcps).toBe(true);
  });

  it('detecta pelo contextSummary mesmo sem a palavra no utterance', () => {
    const intent = detectToolingIntent(
      'continua',
      'Solicitação: seguir skill impeccable\n  ok',
      [skill('impeccable')],
      [],
    );
    expect(intent.wantsSkills).toBe(true);
    expect(intent.matchedSkills[0]?.id).toBe('impeccable');
  });
});

describe('resolveOnDemandTooling', () => {
  it('não injeta blocos quando o contexto não pede', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'od-tooling-'));
    roots.push(root);
    await mkdir(path.join(root, '.cursor', 'skills', 'demo'), {
      recursive: true,
    });
    await writeFile(
      path.join(root, '.cursor', 'skills', 'demo', 'SKILL.md'),
      '# Demo\nFaça X.',
      'utf8',
    );

    const blocks = await resolveOnDemandTooling(root, 'refatorar auth', null);
    expect(blocks.skillsBlock).toBeNull();
    expect(blocks.mcpsBlock).toBeNull();
  });

  it('injeta corpo da skill quando o nome é pedido', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'od-tooling-skill-'));
    roots.push(root);
    await mkdir(path.join(root, '.cursor', 'skills', 'demo'), {
      recursive: true,
    });
    await writeFile(
      path.join(root, '.cursor', 'skills', 'demo', 'SKILL.md'),
      '---\nname: demo\ndescription: Demo\n---\n\n# Demo\nPasso especial.',
      'utf8',
    );

    const blocks = await resolveOnDemandTooling(
      root,
      'usa a skill demo nesta solicitação',
      null,
    );
    expect(blocks.skillsBlock).toContain('skill:demo');
    expect(blocks.skillsBlock).toContain('Passo especial');
    expect(blocks.mcpsBlock).toBeNull();
  });

  it('injeta catálogo MCP sem secrets quando pedido', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'od-tooling-mcp-'));
    roots.push(root);
    await mkdir(path.join(root, '.cursor'), { recursive: true });
    await writeFile(
      path.join(root, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          mage: {
            url: 'https://mcp.mage.space/mcp',
            headers: { Authorization: 'secret-token' },
          },
        },
      }),
      'utf8',
    );

    const blocks = await resolveOnDemandTooling(root, 'quais mcps tenho?', null);
    expect(blocks.mcpsBlock).toContain('mage');
    expect(blocks.mcpsBlock).not.toMatch(/secret-token/i);
    expect(blocks.skillsBlock).toBeNull();
  });
});
