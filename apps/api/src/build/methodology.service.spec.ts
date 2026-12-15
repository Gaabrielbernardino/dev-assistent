import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMethodology, unregisterMethodology } from './build-methodology.js';
import { MethodologyService } from './methodology.service.js';

describe('MethodologyService', () => {
  let dataDir: string;
  let skillDir: string;
  let prevDataDir: string | undefined;
  let service: MethodologyService;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'meth-data-'));
    skillDir = await mkdtemp(path.join(tmpdir(), 'meth-skill-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = dataDir;

    const cursorSkills = path.join(skillDir, '.cursor', 'skills', 'builder-brief');
    await mkdir(cursorSkills, { recursive: true });
    await writeFile(
      path.join(cursorSkills, 'methodology.json'),
      JSON.stringify({
        id: 'builder-brief',
        label: 'Builder Brief',
        stages: [
          {
            id: 'conception',
            label: 'Concepção',
            allows: ['questions', 'docs'],
            exit: 'Brief aprovado',
            requiresApprovalToLeave: true,
          },
          {
            id: 'implementation',
            label: 'Implementação',
            allows: ['code', 'recipes', 'tests'],
            exit: 'Fatia ok',
          },
        ],
      }),
    );
    await writeFile(path.join(cursorSkills, 'SKILL.md'), '# Builder Brief\n');

    const projectsService = {
      getBySlug: vi.fn(async (slug: string) =>
        slug === 'loja'
          ? {
              id: 'p1',
              slug: 'loja',
              localPath: skillDir,
              methodologyId: 'auto',
              currentStageId: 'idea',
            }
          : null,
      ),
      update: vi.fn(async () => ({})),
      setStageByIdOrSlug: vi.fn(async () => ({})),
    };
    service = new MethodologyService(projectsService as never);
    await service.onModuleInit();
  });

  afterEach(async () => {
    unregisterMethodology('builder-brief');
    unregisterMethodology('custom-test');
    if (prevDataDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
    else process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    await rm(dataDir, { recursive: true, force: true });
    await rm(skillDir, { recursive: true, force: true });
  });

  it('C12: import local com methodology.json gera proposta; confirm aplica snapshot', async () => {
    const proposal = await service.importSkill({
      source: 'local',
      ref: 'builder-brief',
      projectSlug: 'loja',
    });
    expect(proposal.status).toBe('proposed');
    expect(proposal.stages.map((s) => s.id)).toEqual([
      'conception',
      'implementation',
    ]);
    expect(getMethodology(proposal.id)).toBeNull();

    const confirmed = await service.confirmImport(proposal.id, {
      applyToProjectSlug: 'loja',
    });
    expect(confirmed.status).toBe('active');
    expect(getMethodology(confirmed.id)?.label).toBe('Builder Brief');
  });

  it('C15/B8: createCustom a partir do Auto e patch de etapa', async () => {
    const custom = await service.createCustom({
      label: 'Meu método',
      fromId: 'auto',
    });
    expect(custom.kind).toBe('custom');
    expect(custom.stages.length).toBeGreaterThanOrEqual(4);

    const patched = await service.patch(custom.id, {
      stages: [
        ...custom.stages.slice(0, 2),
        {
          id: 'security',
          label: 'Revisão de segurança',
          description: '',
          allows: ['docs', 'code'],
          exit: 'Checklist ok',
          requiresApprovalToLeave: true,
          extraGates: ['checklist de segurança'],
          defaultCapability: 'docs',
        },
        ...custom.stages.slice(2),
      ],
    });
    expect(patched.stages.some((s) => s.id === 'security')).toBe(true);
    expect(patched.stages.find((s) => s.id === 'security')?.extraGates).toEqual([
      'checklist de segurança',
    ]);
  });

  it('export gera SKILL.md + methodology.json reimportáveis', async () => {
    const custom = await service.createCustom({ label: 'Exportável', fromId: 'auto' });
    const exported = await service.export(custom.id);
    expect(exported.methodologyJson).toContain(custom.id);
    expect(exported.skillMd).toContain('# Exportável');
    expect(exported.skillMd).toContain('```json');
  });
});
