import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadProjectPolicy } from './project-policy.js';

describe('loadProjectPolicy', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'da-policy-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('retorna null sem docs', async () => {
    expect(await loadProjectPolicy(root)).toBeNull();
  });

  it('injeta AGENTS.md e PROJETO.md quando existem', async () => {
    await writeFile(path.join(root, 'AGENTS.md'), '# Regras\nSem push.', 'utf8');
    await mkdir(path.join(root, 'docs', 'projeto'), { recursive: true });
    await writeFile(
      path.join(root, 'docs', 'projeto', 'PROJETO.md'),
      '# Memória\nCiclo atual.',
      'utf8',
    );

    const policy = await loadProjectPolicy(root);
    expect(policy).toContain('### AGENTS.md');
    expect(policy).toContain('Sem push.');
    expect(policy).toContain('### docs/projeto/PROJETO.md');
    expect(policy).toContain('Ciclo atual.');
  });

  it('respeita o teto de caracteres', async () => {
    await writeFile(
      path.join(root, 'AGENTS.md'),
      'X'.repeat(5000),
      'utf8',
    );
    const policy = await loadProjectPolicy(root, 500);
    expect(policy!.length).toBeLessThanOrEqual(500);
  });
});
