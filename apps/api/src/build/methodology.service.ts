import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service.js';
import {
  AUTO_METHODOLOGY,
  getMethodology,
  listMethodologies,
  registerMethodology,
  unregisterMethodology,
  type Methodology,
  type MethodologyStage,
} from './build-methodology.js';
import { BuildStore } from './build.store.js';
import {
  githubSkillRawUrl,
  loadSkillFromDir,
  parseSkillMarkdown,
  resolveLocalSkill,
} from './methodology-parse.js';
import {
  MethodologyStore,
  sanitizeStages,
  type StoredMethodology,
} from './methodology-store.js';

export type ImportMethodologyDto = {
  source: 'local' | 'github' | 'file';
  /** Id da skill local, URL do GitHub, ou caminho absoluto da pasta. */
  ref: string;
  projectSlug?: string | null;
};

export type ConfirmImportDto = {
  stages?: MethodologyStage[];
  label?: string;
  /** Se true, aplica a metodologia no projeto após confirmar. */
  applyToProjectSlug?: string | null;
};

export type CreateCustomDto = {
  label: string;
  fromId?: string;
  stages?: MethodologyStage[];
};

export type PatchMethodologyDto = {
  label?: string;
  stages?: MethodologyStage[];
};

@Injectable()
export class MethodologyService implements OnModuleInit {
  constructor(
    private readonly projectsService: ProjectsService,
    @Optional()
    private readonly store: MethodologyStore = new MethodologyStore(),
    @Optional() private readonly goals: BuildStore = new BuildStore(),
  ) {}

  async onModuleInit(): Promise<void> {
    const items = await this.store.readAll();
    for (const item of items) {
      if (item.status === 'active') {
        registerMethodology(this.toPublic(item));
      }
    }
  }

  list(): Methodology[] {
    return listMethodologies();
  }

  getById(id: string): Methodology {
    const methodology = getMethodology(id);
    if (!methodology) throw new NotFoundException('Metodologia não encontrada');
    return methodology;
  }

  async listProposals(): Promise<StoredMethodology[]> {
    return (await this.store.readAll()).filter((item) => item.status === 'proposed');
  }

  /**
   * Lê a skill e devolve proposta — nada é aplicado até confirm-import.
   */
  async importSkill(dto: ImportMethodologyDto): Promise<StoredMethodology> {
    const source = dto.source;
    const ref = dto.ref?.trim();
    if (!source || !ref) {
      throw new BadRequestException('source e ref são obrigatórios');
    }

    let parsed;
    let sourceRef = ref;

    if (source === 'local') {
      let projectPath: string | null = null;
      if (dto.projectSlug) {
        const project = await this.projectsService.getBySlug(dto.projectSlug);
        projectPath = project?.localPath ?? null;
      }
      const skill = await resolveLocalSkill(ref, projectPath);
      if (!skill) {
        throw new NotFoundException(
          `Skill local “${ref}” não encontrada em .cursor/skills, .agents/skills nem nas pastas do usuário.`,
        );
      }
      parsed = await loadSkillFromDir(skill.dir, skill.id);
      sourceRef = skill.absPath;
    } else if (source === 'file') {
      parsed = await loadSkillFromDir(ref, pathBasename(ref));
      sourceRef = ref;
    } else if (source === 'github') {
      const rawUrl = githubSkillRawUrl(ref);
      if (!rawUrl) {
        throw new BadRequestException(
          'URL do GitHub inválida. Use https://github.com/org/repo ou …/tree/branch/pasta',
        );
      }
      const response = await fetch(rawUrl, {
        headers: { Accept: 'text/plain' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        throw new BadRequestException(
          `Não consegui baixar a skill (${response.status}). Confira se o repo é público e o caminho tem SKILL.md.`,
        );
      }
      const markdown = await response.text();
      const fallbackId =
        ref.match(/github\.com\/[^/]+\/([^/#?]+)/i)?.[1]?.replace(/\.git$/, '') ||
        'github-skill';
      parsed = await parseSkillMarkdown(markdown, fallbackId);
      sourceRef = rawUrl;
    } else {
      throw new BadRequestException('source inválido');
    }

    if (parsed.stages.length === 0) {
      throw new BadRequestException(
        'A skill não gerou etapas. Use Auto, edite um Custom, ou adicione um bloco methodology / títulos de etapa no markdown.',
      );
    }

    const now = new Date().toISOString();
    let id = parsed.id;
    if (id === 'auto' || getMethodology(id)?.kind === 'auto') {
      id = `${parsed.id}-skill`;
    }
    // Proposta nova: se já existe active com mesmo id, versiona o id da proposta.
    const existing = (await this.store.readAll()).find(
      (item) => item.id === id && item.status === 'active',
    );
    if (existing) {
      id = `${id}-v${existing.snapshotVersion + 1}`;
    }

    const proposal: StoredMethodology = {
      id,
      kind: 'skill',
      label: parsed.label,
      source: { type: source, ref: sourceRef },
      stages: parsed.stages,
      snapshotVersion: existing ? existing.snapshotVersion + 1 : 1,
      status: 'proposed',
      warnings: parsed.warnings,
      sourceExcerpt: parsed.sourceExcerpt,
      importedAt: now,
      updatedAt: now,
    };

    await this.store.update((items) => [
      ...items.filter((item) => !(item.id === proposal.id && item.status === 'proposed')),
      proposal,
    ]);
    return proposal;
  }

  async confirmImport(
    id: string,
    dto: ConfirmImportDto = {},
  ): Promise<StoredMethodology> {
    // Holder evita narrowing `never` (TS não rastreia assign em callback).
    const holder: { value: StoredMethodology | null } = { value: null };
    await this.store.update((items) => {
      const index = items.findIndex(
        (item) => item.id === id && item.status === 'proposed',
      );
      if (index < 0) {
        throw new NotFoundException('Proposta de importação não encontrada');
      }
      const current = items[index];
      const stages = dto.stages
        ? sanitizeStages(dto.stages)
        : current.stages;
      if (stages.length === 0) {
        throw new BadRequestException('Não dá para confirmar metodologia sem etapas.');
      }
      const now = new Date().toISOString();
      const active: StoredMethodology = {
        ...current,
        label: dto.label?.trim() || current.label,
        stages,
        status: 'active',
        warnings: current.warnings.filter((w) => !/segredo/i.test(w)),
        updatedAt: now,
      };
      const without = items.filter(
        (item) => !(item.id === id && (item.status === 'proposed' || item.status === 'active')),
      );
      without.push(active);
      holder.value = active;
      return without;
    });

    const confirmed = holder.value;
    if (!confirmed) throw new NotFoundException('Proposta não encontrada');
    registerMethodology(this.toPublic(confirmed));

    const applySlug = dto.applyToProjectSlug?.trim();
    if (applySlug) {
      // Confirmar a importação já autoriza aplicar no projeto (mesmo com
      // objetivo em aberto — o plano novo nasce depois, com estas etapas).
      await this.applyToProject(applySlug, confirmed.id, { confirm: true });
    }
    return confirmed;
  }

  async createCustom(dto: CreateCustomDto): Promise<StoredMethodology> {
    const label = dto.label?.trim();
    if (!label) throw new BadRequestException('label é obrigatório');

    const from = dto.fromId ? getMethodology(dto.fromId) : AUTO_METHODOLOGY;
    if (dto.fromId && !from) {
      throw new NotFoundException(`Metodologia base “${dto.fromId}” não encontrada`);
    }
    const stages = sanitizeStages(
      dto.stages ?? from?.stages ?? AUTO_METHODOLOGY.stages,
    );
    if (stages.length === 0) {
      throw new BadRequestException('Custom precisa de ao menos uma etapa');
    }

    const now = new Date().toISOString();
    const id = `custom-${randomUUID().slice(0, 8)}`;
    const item: StoredMethodology = {
      id,
      kind: 'custom',
      label,
      source: { type: 'builtin', ref: dto.fromId ?? 'auto' },
      stages,
      snapshotVersion: 1,
      status: 'active',
      warnings: [],
      sourceExcerpt: null,
      importedAt: now,
      updatedAt: now,
    };
    await this.store.update((items) => [...items, item]);
    registerMethodology(this.toPublic(item));
    return item;
  }

  async patch(id: string, dto: PatchMethodologyDto): Promise<StoredMethodology> {
    if (id === 'auto') {
      throw new BadRequestException(
        'A metodologia Auto é fixa. Crie um Custom a partir dela para editar.',
      );
    }
    let updated: StoredMethodology | null = null;
    await this.store.update((items) => {
      const index = items.findIndex(
        (item) => item.id === id && item.status === 'active',
      );
      if (index < 0) throw new NotFoundException('Metodologia não encontrada');
      const current = items[index];
      if (current.kind === 'skill') {
        // Editar skill vira custom (snapshot independente).
      }
      const next: StoredMethodology = {
        ...current,
        kind: 'custom',
        label: dto.label?.trim() || current.label,
        stages: dto.stages ? sanitizeStages(dto.stages) : current.stages,
        snapshotVersion: current.snapshotVersion + 1,
        updatedAt: new Date().toISOString(),
      };
      if (next.stages.length === 0) {
        throw new BadRequestException('Custom precisa de ao menos uma etapa');
      }
      items[index] = next;
      updated = next;
      return items;
    });
    if (!updated) throw new NotFoundException('Metodologia não encontrada');
    registerMethodology(this.toPublic(updated));
    return updated;
  }

  async export(id: string): Promise<{
    methodologyJson: string;
    skillMd: string;
  }> {
    const methodology = this.getById(id);
    const methodologyJson = `${JSON.stringify(
      {
        methodology: {
          id: methodology.id,
          label: methodology.label,
          stages: methodology.stages,
        },
      },
      null,
      2,
    )}\n`;
    const skillMd = [
      '---',
      `name: ${methodology.label}`,
      `description: Metodologia exportada da mesa (${methodology.kind})`,
      '---',
      '',
      `# ${methodology.label}`,
      '',
      ...methodology.stages.flatMap((stage) => [
        `## ${stage.label}`,
        '',
        stage.description || stage.exit,
        '',
        `- Permite: ${stage.allows.join(', ')}`,
        `- Saída: ${stage.exit}`,
        '',
      ]),
      '',
      '```json',
      JSON.stringify(
        {
          methodology: {
            id: methodology.id,
            label: methodology.label,
            stages: methodology.stages,
          },
        },
        null,
        2,
      ),
      '```',
      '',
    ].join('\n');
    return { methodologyJson, skillMd };
  }

  /**
   * Troca a metodologia do projeto. Com objetivo ativo, exige `confirm: true`
   * e opcionalmente o stageId de destino.
   */
  async applyToProject(
    projectSlug: string,
    methodologyId: string,
    options: { confirm?: boolean; stageId?: string } = {},
  ): Promise<{
    projectSlug: string;
    methodologyId: string;
    currentStageId: string;
    mapping: Array<{ from: string | null; to: string }>;
    needsConfirmation?: boolean;
    message?: string;
  }> {
    const methodology = getMethodology(methodologyId);
    if (!methodology) {
      throw new NotFoundException(`Metodologia “${methodologyId}” não encontrada`);
    }
    const project = await this.projectsService.getBySlug(projectSlug);
    if (!project) throw new NotFoundException('Projeto não encontrado');

    const activeGoals = (await this.goals.readAll()).filter(
      (goal) =>
        goal.projectSlug === projectSlug &&
        (goal.status === 'active' || goal.status === 'awaiting_plan_confirmation'),
    );
    const fromStage = getMethodology(project.methodologyId)?.stages.find(
      (s) => s.id === project.currentStageId,
    );
    const mapped =
      methodology.stages.find(
        (s) =>
          s.id === project.currentStageId ||
          s.label.toLowerCase() === fromStage?.label.toLowerCase(),
      ) ?? methodology.stages[0];

    const mapping = [
      {
        from: fromStage ? `${fromStage.label} (${project.methodologyId})` : null,
        to: `${mapped.label} (${methodology.id})`,
      },
    ];

    if (activeGoals.length > 0 && !options.confirm) {
      return {
        projectSlug,
        methodologyId,
        currentStageId: mapped.id,
        mapping,
        needsConfirmation: true,
        message: `Há ${activeGoals.length} objetivo(s) em andamento. Confirme a troca de metodologia (etapa sugerida: ${mapped.label}).`,
      };
    }

    const stageId = options.stageId?.trim() || mapped.id;
    if (!methodology.stages.some((s) => s.id === stageId)) {
      throw new BadRequestException(`Etapa “${stageId}” não existe em ${methodologyId}`);
    }

    await this.projectsService.update(project.id, { methodologyId });
    await this.projectsService.setStageByIdOrSlug(project.id, {
      stageId,
      fromSuggestion: false,
    });

    return {
      projectSlug,
      methodologyId,
      currentStageId: stageId,
      mapping,
    };
  }

  private toPublic(item: StoredMethodology): Methodology {
    const { status: _s, warnings: _w, importedAt: _i, updatedAt: _u, sourceExcerpt: _e, ...rest } =
      item;
    return rest;
  }
}

function pathBasename(value: string): string {
  const parts = value.replace(/\\/g, '/').split('/');
  return parts.filter(Boolean).at(-1) || 'imported';
}
