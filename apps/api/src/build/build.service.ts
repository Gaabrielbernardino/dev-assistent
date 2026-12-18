import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { parseOrderProviderPin } from '../agent/capability-routing.js';
import type { Order } from '../orders/order.types.js';
import { OrdersService } from '../orders/orders.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { SessionService } from '../session/session.service.js';
import { WorkSessionsService } from '../work-sessions/work-sessions.service.js';
import {
  getMethodology,
  getStage,
  stageAllows,
  stageGateMessage,
  suggestNextAutoStage,
} from './build-methodology.js';
import {
  HEURISTIC_PLANNER_ID,
  planFromMethodology,
  planFromRecipe,
  planHeuristic,
  type PlannerOutput,
} from './build-planner.js';
import {
  findRecipe,
  listRecipes,
  suggestRecipes,
  summarizeRecipe,
  type RecipeSummary,
} from './build-recipes.js';
import { BuildStore } from './build.store.js';
import {
  stepStatusFromOrder,
  type ApplyRecipeDto,
  type BuildGoal,
  type BuildMilestone,
  type BuildStep,
  type CreateBuildGoalDto,
} from './build.types.js';

/** Arquivos que não contam como “projeto já existe”. */
const IGNORED_ENTRIES = new Set(['.git', '.gitignore', '.DS_Store', 'Thumbs.db']);

export async function isRepoEmpty(localPath: string): Promise<boolean> {
  try {
    const entries = await readdir(localPath);
    return entries.every((name) => IGNORED_ENTRIES.has(name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

@Injectable()
export class BuildService {
  /** Evita dois advances do mesmo passo sob polling concorrente. */
  private readonly advancing = new Set<string>();

  constructor(
    private readonly ordersService: OrdersService,
    private readonly projectsService: ProjectsService,
    private readonly sessionService: SessionService,
    private readonly workSessionsService: WorkSessionsService,
    @Optional() private readonly store: BuildStore = new BuildStore(),
  ) {}

  async list(projectSlug?: string): Promise<BuildGoal[]> {
    const slug = projectSlug?.trim();
    const goals = (await this.store.readAll())
      .filter((goal) => !slug || goal.projectSlug === slug)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Um objetivo com falha ao auto-avançar não pode derrubar a lista inteira.
    return Promise.all(
      goals.map((goal) =>
        this.withDerivedStatus(goal).catch(() =>
          this.withDerivedStatus(goal, { autoAdvance: false }),
        ),
      ),
    );
  }

  async getById(id: string): Promise<BuildGoal> {
    return this.withDerivedStatus(await this.findOrThrow(id));
  }

  async create(dto: CreateBuildGoalDto): Promise<BuildGoal> {
    const utterance = dto.utterance?.trim() ?? '';
    if (!utterance) {
      throw new BadRequestException('Objetivo vazio: diga o que quer construir.');
    }
    const { projectSlug, localPath } = await this.resolveProject(dto);
    const project = await this.projectsService.getBySlug(projectSlug);
    const methodology = project
      ? getMethodology(project.methodologyId)
      : null;
    const useMethodologyPlan =
      methodology != null &&
      methodology.id !== 'auto' &&
      methodology.kind !== 'auto' &&
      methodology.stages.length > 0;

    const planned = useMethodologyPlan
      ? planFromMethodology({
          utterance,
          projectSlug,
          methodology: methodology!,
        })
      : planHeuristic({
          utterance,
          projectSlug,
          repoEmpty: await isRepoEmpty(localPath),
        });
    const plannerId = useMethodologyPlan
      ? `methodology:${methodology!.id}:v${methodology!.snapshotVersion}`
      : HEURISTIC_PLANNER_ID;
    return this.saveGoal(dto, utterance, projectSlug, planned, plannerId, null);
  }

  listRecipes(): RecipeSummary[] {
    return listRecipes().map(summarizeRecipe);
  }

  /**
   * Cria uma solicitação `needs_confirmation` para copiar padrão entre projetos.
   * Fonte é read-only no contrato do passo.
   */
  async copyPattern(input: {
    sourceProjectSlug: string;
    targetProjectSlug: string;
    patternHint: string;
    source?: Order['source'];
    workSessionId?: string | null;
  }): Promise<Order> {
    const sourceSlug = input.sourceProjectSlug?.trim();
    const targetSlug = input.targetProjectSlug?.trim();
    const hint = input.patternHint?.trim() || 'padrão solicitação';
    if (!sourceSlug || !targetSlug) {
      throw new BadRequestException(
        'Informe o projeto fonte e o projeto alvo para copiar o padrão.',
      );
    }
    if (sourceSlug === targetSlug) {
      throw new BadRequestException('Fonte e alvo precisam ser projetos diferentes.');
    }
    const source = await this.projectsService.getBySlug(sourceSlug);
    const target = await this.projectsService.getBySlug(targetSlug);
    if (!source) throw new BadRequestException(`Projeto fonte não encontrado: ${sourceSlug}`);
    if (!target) throw new BadRequestException(`Projeto alvo não encontrado: ${targetSlug}`);
    if (!source.localPath) {
      throw new BadRequestException(`O projeto ${sourceSlug} não tem pasta local.`);
    }
    if (!target.localPath) {
      throw new BadRequestException(`O projeto ${targetSlug} não tem pasta local.`);
    }

    const { describeCopyPattern } = await import('./copy-pattern.js');
    const copy = describeCopyPattern({
      sourceProjectSlug: sourceSlug,
      targetProjectSlug: targetSlug,
      patternHint: hint,
    });
    const instruction =
      `Leia o padrão de “${hint}” no projeto fonte ${sourceSlug} (somente leitura; não altere arquivos lá). ` +
      `Proponha e implemente o equivalente só em ${targetSlug}. Não faça commit nem push.`;

    return this.ordersService.create(
      {
        utterance: `${copy.utterance}. ${instruction}`,
        source: input.source ?? 'text',
        projectSlug: targetSlug,
        workSessionId: input.workSessionId ?? null,
      },
      {
        interpretation: {
          projectSlug: targetSlug,
          intent: 'implement',
          interpretedAction: 'copy_pattern',
          confidence: 1,
          risk: 'low',
          reason: `Copiar padrão de ${sourceSlug} → ${targetSlug}`,
          alternatives: [],
          highImpact: false,
          status: 'needs_confirmation',
          confirmationPrompt: `${copy.effectSummary}\n${copy.limitsSummary}\nConfirma?`,
          message: copy.effectSummary,
          source: input.source ?? 'text',
          interpretationErrorCode: null,
        },
        capability: 'code',
      },
    );
  }

  /** Cria um objetivo a partir da receita; segue o mesmo aceite de plano. */
  async applyRecipe(recipeQuery: string, dto: ApplyRecipeDto): Promise<BuildGoal> {
    const recipe = findRecipe(recipeQuery);
    if (!recipe) {
      const names = suggestRecipes(recipeQuery).map((r) => r.id);
      throw new NotFoundException(
        `Receita “${recipeQuery}” não existe. Parecidas: ${names.join(', ')}.`,
      );
    }
    const { projectSlug } = await this.resolveProject(dto);
    const project = await this.projectsService.getBySlug(projectSlug);
    if (project) {
      const stage = getStage(project.methodologyId, project.currentStageId);
      if (stage && !stageAllows(stage, 'recipes')) {
        throw new BadRequestException(stageGateMessage(stage, 'recipes'));
      }
      if (
        stage &&
        recipe.allowedStages.length > 0 &&
        !recipe.allowedStages.includes(project.currentStageId)
      ) {
        throw new BadRequestException(
          `A receita “${recipe.title}” não se aplica na etapa “${stage.label}”. Avance a etapa ou escolha outra receita.`,
        );
      }
    }
    const utterance = dto.utterance?.trim() || `Receita ${recipe.title}`;
    return this.saveGoal(
      dto,
      utterance,
      projectSlug,
      planFromRecipe(recipe, projectSlug),
      `recipe:${recipe.id}`,
      recipe.id,
    );
  }

  private async resolveProject(
    dto: Pick<CreateBuildGoalDto, 'projectSlug' | 'workSessionId'>,
  ): Promise<{ projectSlug: string; localPath: string }> {
    const projectSlug = await this.resolveProjectSlug(dto);
    if (!projectSlug) {
      throw new BadRequestException(
        'Nenhum projeto definido: escolha o projeto antes de criar o objetivo.',
      );
    }
    const project = await this.projectsService.getBySlug(projectSlug);
    if (!project) {
      throw new BadRequestException(`Projeto não encontrado: ${projectSlug}`);
    }
    if (!project.localPath) {
      throw new BadRequestException(
        `O projeto ${projectSlug} não tem pasta local; configure-a antes de construir.`,
      );
    }
    return { projectSlug, localPath: project.localPath };
  }

  private async saveGoal(
    dto: Pick<CreateBuildGoalDto, 'source' | 'workSessionId'>,
    utterance: string,
    projectSlug: string,
    planned: PlannerOutput,
    plannerId: string,
    recipeId: string | null,
  ): Promise<BuildGoal> {
    const milestones: BuildMilestone[] = planned.milestones.map((item) => ({
      id: randomUUID(),
      label: item.label,
      status: 'pending',
      evidence: null,
    }));
    const steps: BuildStep[] = planned.steps.map(
      ({ milestoneLabel, ...item }, i) => ({
        ...item,
        id: randomUUID(),
        recipeId,
        status: 'pending',
        orderIds: [],
        milestoneIds: [milestones[i].id],
      }),
    );

    const now = new Date().toISOString();
    const goal: BuildGoal = {
      id: randomUUID(),
      projectSlug,
      workSessionId: dto.workSessionId?.trim() || null,
      utterance,
      source: dto.source ?? 'text',
      title: planned.title,
      status: 'awaiting_plan_confirmation',
      planSummary: planned.planSummary,
      plannerId,
      recipeId,
      steps,
      milestones,
      planConfirmedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.store.update((goals) => [...goals, goal]);
    return goal;
  }

  /**
   * Confirma o plano e inicia o passo 1. Idempotente: confirmar de novo um plano
   * já ativo não cria outra solicitação — mas, se o passo 1 nunca chegou a ser
   * criado (falha ou queda entre ativar e iniciar), confirmar de novo o retoma.
   */
  async confirmPlan(id: string): Promise<BuildGoal> {
    const initial = await this.findOrThrow(id);
    if (initial.status === 'cancelled') {
      throw new ConflictException('Objetivo cancelado: crie um novo.');
    }
    const firstStep = initial.steps[0];
    const lockKey = firstStep ? `${id}:${firstStep.id}` : null;
    if (lockKey && this.advancing.has(lockKey)) return this.getById(id);
    if (lockKey) this.advancing.add(lockKey);
    try {
      await this.store.update((goals) => {
        const index = goals.findIndex((goal) => goal.id === id);
        if (index < 0) throw new NotFoundException('Objetivo não encontrado');
        const goal = goals[index];
        if (goal.status === 'cancelled') {
          throw new ConflictException('Objetivo cancelado: crie um novo.');
        }
        if (goal.status !== 'awaiting_plan_confirmation') return goals;
        const now = new Date().toISOString();
        goals[index] = {
          ...goal,
          status: 'active',
          planConfirmedAt: now,
          updatedAt: now,
        };
        return goals;
      });

      // Reconcilia antes de decidir: uma solicitação já criada (buildStepRef)
      // sem vínculo em orderIds não pode gerar um passo 1 duplicado.
      const current = await this.withDerivedStatus(await this.findOrThrow(id), {
        autoAdvance: false,
      });
      const first = current.steps[0];
      if (
        current.status === 'active' &&
        first &&
        first.orderIds.length === 0 &&
        first.status === 'pending'
      ) {
        await this.startStep(current, 0);
      }
    } finally {
      if (lockKey) this.advancing.delete(lockKey);
    }
    return this.getById(id);
  }

  /**
   * Inicia o próximo passo pendente se o anterior estiver `done`.
   * Plano confirmado autoriza passos não-alto-impacto; alto impacto cria
   * solicitação `needs_confirmation` (gate global). Passo `failed` não avança.
   */
  async advance(id: string): Promise<BuildGoal> {
    const goal = await this.withDerivedStatus(await this.findOrThrow(id), {
      autoAdvance: false,
    });
    if (goal.status !== 'active') {
      throw new ConflictException('Só objetivos ativos avançam de passo.');
    }
    const nextIndex = goal.steps.findIndex(
      (item) => item.orderIds.length === 0 && item.status === 'pending',
    );
    if (nextIndex < 0) return goal;

    // Passo 0 não tem anterior: chega aqui se o início do plano foi interrompido.
    const previous = nextIndex > 0 ? goal.steps[nextIndex - 1] : null;
    if (nextIndex > 0 && previous?.status !== 'done') {
      throw new ConflictException(
        previous?.status === 'failed'
          ? 'O passo anterior falhou: corrija ou cancele o objetivo antes de avançar.'
          : 'O passo anterior ainda não terminou.',
      );
    }

    const lockKey = `${goal.id}:${goal.steps[nextIndex].id}`;
    if (this.advancing.has(lockKey)) return this.getById(id);
    this.advancing.add(lockKey);
    try {
      await this.startStep(goal, nextIndex);
    } finally {
      this.advancing.delete(lockKey);
    }
    return this.getById(id);
  }

  async cancel(id: string): Promise<BuildGoal> {
    const current = await this.withDerivedStatus(await this.findOrThrow(id), {
      autoAdvance: false,
    });
    if (current.status === 'cancelled') return current;
    // "completed" é derivado das solicitações (nunca persistido): checar só o
    // valor guardado deixaria cancelar um objetivo já concluído.
    if (current.status === 'completed') {
      throw new ConflictException('Objetivo já concluído.');
    }
    // Grupos de alto impacto compartilham a mesma solicitação: cancela uma vez.
    // Aguardando confirmação também conta — senão ela ainda poderia ser aprovada
    // e rodar trabalho de um objetivo cancelado.
    const openOrderIds = new Set<string>();
    for (const item of current.steps) {
      const lastOrderId = item.orderIds.at(-1);
      if (
        lastOrderId &&
        (item.status === 'running' || item.status === 'needs_confirmation')
      ) {
        openOrderIds.add(lastOrderId);
      }
    }
    for (const orderId of openOrderIds) {
      await this.ordersService.cancel(orderId).catch(() => undefined);
    }
    await this.store.update((goals) => {
      const index = goals.findIndex((goal) => goal.id === id);
      if (index < 0) throw new NotFoundException('Objetivo não encontrado');
      const goal = goals[index];
      if (goal.status === 'cancelled') return goals;
      if (goal.status === 'completed') {
        throw new ConflictException('Objetivo já concluído.');
      }
      const now = new Date().toISOString();
      goals[index] = {
        ...goal,
        status: 'cancelled',
        cancelledAt: now,
        updatedAt: now,
      };
      return goals;
    });
    return this.getById(id);
  }

  /**
   * Alto impacto contíguo (mesmo objetivo = mesmo projeto/branch) vira **um**
   * solicitação de confirmação listando cada ação (C24). Recusar cancela o grupo.
   */
  private contiguousHighImpactGroup(
    goal: BuildGoal,
    startIndex: number,
  ): BuildStep[] {
    const first = goal.steps[startIndex];
    if (!first) return [];
    if (!first.highImpact) return [first];
    const group = [first];
    for (let i = startIndex + 1; i < goal.steps.length; i += 1) {
      const next = goal.steps[i];
      if (
        !next.highImpact ||
        next.orderIds.length > 0 ||
        next.status !== 'pending'
      ) {
        break;
      }
      group.push(next);
    }
    return group;
  }

  private async startStep(goal: BuildGoal, stepIndex: number): Promise<Order> {
    const group = this.contiguousHighImpactGroup(goal, stepIndex);
    const current = group[0];
    if (!current) {
      throw new ConflictException('Passo inexistente para iniciar.');
    }
    const total = goal.steps.length;
    const grouped = group.length > 1;
    const utterance = grouped
      ? `Passos ${group.map((s) => s.index).join(', ')}/${total} do objetivo “${goal.title}” (alto impacto agrupado). ` +
        group
          .map((s) => `Passo ${s.index} — ${s.title}: ${s.instruction}`)
          .join(' ') +
        ' Faça só estes passos, na ordem.'
      : `Passo ${current.index}/${total} do objetivo “${goal.title}” — ${current.title}. ${current.instruction} Faça só este passo.`;

    const confirmationPrompt = !current.highImpact
      ? null
      : grouped
        ? [
            'Vou fazer estas ações de alto impacto:',
            ...group.map((s, i) => `${i + 1}. ${s.effectSummary}`),
            `Confirma? Recusar cancela ${group.length === 2 ? 'as duas' : 'todas'}.`,
          ].join('\n')
        : current.effectSummary;

    const order = await this.ordersService.create(
      {
        utterance,
        source: goal.source,
        projectSlug: goal.projectSlug,
        workSessionId: goal.workSessionId,
      },
      {
        interpretation: {
          projectSlug: goal.projectSlug,
          intent: 'implement',
          interpretedAction: 'implement',
          confidence: 1,
          risk: current.highImpact ? 'high' : 'low',
          reason: grouped
            ? 'Grupo de alto impacto contíguo (plano confirmado)'
            : 'Passo de plano confirmado pelo usuário',
          alternatives: [],
          highImpact: current.highImpact,
          status: current.highImpact ? 'needs_confirmation' : 'accepted_stub',
          confirmationPrompt,
          message: null,
          source: goal.source,
          interpretationErrorCode: current.highImpact ? 'high_impact_gate' : null,
        },
        buildStepRef: { goalId: goal.id, stepId: current.id },
        capability: current.capability,
        providerPin: parseOrderProviderPin(utterance),
      },
    );

    const groupIds = new Set(group.map((s) => s.id));
    let cancelledMeanwhile = false;
    await this.store.update((goals) => {
      const index = goals.findIndex((item) => item.id === goal.id);
      if (index < 0) return goals;
      const stored = goals[index];
      cancelledMeanwhile = stored.status === 'cancelled';
      goals[index] = {
        ...stored,
        workSessionId: stored.workSessionId ?? order.workSessionId,
        steps: stored.steps.map((item) =>
          groupIds.has(item.id)
            ? {
                ...item,
                orderIds: [...item.orderIds, order.id],
                routing: order.routing ?? item.routing ?? null,
              }
            : item,
        ),
        updatedAt: new Date().toISOString(),
      };
      return goals;
    });
    // O objetivo foi cancelado enquanto a solicitação era criada: não deixa
    // trabalho de um objetivo cancelado rodando (ou aguardando aprovação).
    if (cancelledMeanwhile) {
      await this.ordersService.cancel(order.id).catch(() => undefined);
    }
    return order;
  }

  /** Status de passo/marco/objetivo vem das solicitações; nada é marcado sem solicitação. */
  private async withDerivedStatus(
    goal: BuildGoal,
    options: { autoAdvance?: boolean } = {},
  ): Promise<BuildGoal> {
    // Retry no Ask pode criar solicitação com buildStepRef sem atualizar orderIds —
    // reconcilia aqui para o plano voltar a refletir o status real.
    const healedSteps = await this.reconcileStepOrders(goal);

    const steps = await Promise.all(
      healedSteps.map(async (item) => {
        const lastOrderId = item.orderIds.at(-1);
        if (!lastOrderId) return item;
        try {
          const order = await this.ordersService.getById(lastOrderId);
          return {
            ...item,
            status: stepStatusFromOrder(order.status),
            routing: order.routing ?? item.routing ?? null,
          };
        } catch {
          return item;
        }
      }),
    );

    const milestones = goal.milestones.map((milestone) => {
      const owners = steps.filter((item) => item.milestoneIds.includes(milestone.id));
      if (owners.length === 0) return milestone;
      if (owners.some((item) => item.status === 'failed')) {
        return { ...milestone, status: 'failed' as const, evidence: null };
      }
      if (owners.every((item) => item.status === 'done')) {
        return {
          ...milestone,
          status: 'done' as const,
          evidence: `Passo ${owners.map((item) => item.index).join(', ')} concluído (declarado pelo agente).`,
        };
      }
      return { ...milestone, status: 'pending' as const, evidence: null };
    });

    const status =
      goal.status === 'active' && steps.every((item) => item.status === 'done')
        ? 'completed'
        : goal.status;

    let stageSuggestion: BuildGoal['stageSuggestion'] = null;
    try {
      const project = await this.projectsService.getBySlug(goal.projectSlug);
      if (project?.methodologyId === 'auto') {
        const nextId = suggestNextAutoStage({
          currentStageId: project.currentStageId,
          // A razão exibida diz “você confirmou o plano”: só vale após a confirmação.
          hasActiveGoal:
            goal.planConfirmedAt != null && status !== 'cancelled',
          allMilestonesDone: milestones.every((m) => m.status === 'done'),
        });
        if (nextId) {
          const next = getStage('auto', nextId);
          if (next) {
            stageSuggestion = {
              stageId: next.id,
              label: next.label,
              reason:
                nextId === 'mvp'
                  ? 'Você confirmou o plano — a etapa Ideia já cumpriu o critério de saída.'
                  : 'Os marcos do plano estão concluídos — parecem prontos para Rodando.',
            };
          }
        }
      }
    } catch {
      // projeto sumiu: sem sugestão
    }

    const derived: BuildGoal = {
      ...goal,
      status,
      steps,
      milestones,
      stageSuggestion,
    };

    if (options.autoAdvance === false || derived.status !== 'active') {
      return derived;
    }

    const nextIndex = derived.steps.findIndex(
      (item) => item.orderIds.length === 0 && item.status === 'pending',
    );
    const previous = nextIndex > 0 ? derived.steps[nextIndex - 1] : null;
    if (nextIndex > 0 && previous?.status === 'done') {
      const lockKey = `${derived.id}:${derived.steps[nextIndex].id}`;
      if (!this.advancing.has(lockKey)) {
        this.advancing.add(lockKey);
        try {
          await this.startStep(derived, nextIndex);
          return this.withDerivedStatus(await this.findOrThrow(derived.id), {
            autoAdvance: false,
          });
        } finally {
          this.advancing.delete(lockKey);
        }
      }
    }
    return derived;
  }

  private async findOrThrow(id: string): Promise<BuildGoal> {
    const goal = (await this.store.readAll()).find((item) => item.id === id);
    if (!goal) throw new NotFoundException('Objetivo não encontrado');
    return goal;
  }

  /**
   * Garante que solicitações com `buildStepRef` (ex.: retry no Ask) entrem em
   * `orderIds` do passo correspondente.
   */
  private async reconcileStepOrders(goal: BuildGoal): Promise<BuildGoal['steps']> {
    const missingByStep = new Map<string, string[]>();
    await Promise.all(
      goal.steps.map(async (item) => {
        const linked = await this.ordersService.listOrdersForBuildStep(
          goal.id,
          item.id,
        );
        const missing = linked
          .map((order) => order.id)
          .filter((id) => !item.orderIds.includes(id));
        if (missing.length > 0) missingByStep.set(item.id, missing);
      }),
    );
    if (missingByStep.size === 0) return goal.steps;

    // Mescla dentro do update, sobre o estado gravado: reescrever o array de
    // passos lido antes apagaria vínculos que outro request gravou nesse meio-tempo.
    let merged = goal.steps;
    await this.store.update((goals) => {
      const index = goals.findIndex((item) => item.id === goal.id);
      if (index < 0) return goals;
      const stored = goals[index];
      const steps = stored.steps.map((item) => {
        const missing = (missingByStep.get(item.id) ?? []).filter(
          (id) => !item.orderIds.includes(id),
        );
        return missing.length > 0
          ? { ...item, orderIds: [...item.orderIds, ...missing] }
          : item;
      });
      merged = steps;
      goals[index] = { ...stored, steps, updatedAt: new Date().toISOString() };
      return goals;
    });
    return merged;
  }

  private async resolveProjectSlug(
    dto: Pick<CreateBuildGoalDto, 'projectSlug' | 'workSessionId'>,
  ): Promise<string | null> {
    const explicit = dto.projectSlug?.trim();
    if (explicit) return explicit;
    const workSessionId = dto.workSessionId?.trim();
    if (workSessionId) {
      try {
        return (await this.workSessionsService.getById(workSessionId)).projectSlug;
      } catch {
        // sessão sumiu: cai para a sessão global
      }
    }
    return this.sessionService.getActiveProjectSlug();
  }
}
