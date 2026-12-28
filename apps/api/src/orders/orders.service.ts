import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { AgentProgress } from '../agent/agent-progress.js';
import {
  ANTIGRAVITY_GEMINI_FAILOVER_MODEL,
  asAgentBackendId,
  estimateQuotaResetAtMs,
  formatQuotaFailoverContext,
  isAgentAuthError,
  isAntigravityThirdPartyQuota,
  isGeminiModelSelection,
  isProviderFailoverError,
  isQuotaLimitError,
  MAX_QUOTA_FAILOVERS,
} from '../agent/agent-quota.js';
import type { AgentBackendId } from '../agent/backend.js';
import {
  hasIntegrationSince,
  type SessionWorktree,
} from '../agent/git-worktrees.js';
import {
  CAPABILITY_PREFERENCE,
  capabilityFromIntent,
  parseOrderProviderPin,
  providerLabel,
  routeCapability,
  type RoutingDecision,
} from '../agent/capability-routing.js';
import {
  routeModel,
  type ModelRoutingDecision,
} from '../agent/model-routing.js';
import {
  resolveCliLoginFromUtterance,
  runDirectCliLogin,
} from '../agent/backends/cli-login.js';
import { cancelCliBackend } from '../agent/backends/cli-process.js';
import { listAgentBackendStatuses } from '../agent/backends/cli-status.js';
import { getAgentBackend } from '../agent/backends/registry.js';
import {
  SubAgentRunner,
  type SubAgentEvent,
  type SubAgentRequest,
  type SubAgentResult,
} from '../agent/sub-agents.js';
import { trustsNativeProjectContext } from '../agent/native-cli-context.js';
import { resolveOnDemandTooling } from '../agent/on-demand-tooling.js';
import { loadProjectPolicy } from '../agent/project-policy.js';
import { listReadyBackendIds } from '../agent/ready-backends.js';
import {
  listProviderModels,
  sanitizePreferredSelection,
} from '../agent/provider-models.js';
import {
  allowForIntent,
  getStage,
  stageAllows,
  stageGateMessage,
} from '../build/build-methodology.js';
import { BuildStore } from '../build/build.store.js';
import type { Capability } from '../build/build.types.js';
import {
  proposeCommitMessage,
  utteranceAsksCommit,
} from '../agent/commit-message.js';
import {
  describeOrderEffect,
  detectGitLimitViolation,
  LIMIT_VIOLATION_MESSAGE,
} from './effect-summary.js';
import {
  captureUndoBaseline,
  getCurrentBranch,
  readHeadSha,
  restoreUndoBaseline,
} from '../agent/git-undo.js';
import {
  assessDiffImpact,
  highImpactSourceFromIntent,
  type DiffImpactAssessment,
} from '../agent/diff-impact.js';
import {
  MAX_CHANGED_FILES,
  captureWorktreeTree,
  diffFileBetween,
  listChangedFilesBetween,
} from '../agent/git-changes.js';
import {
  interpretUtterance,
  type InterpretResponse,
} from '../orchestrator/orchestrator.client.js';
import {
  ProjectLanes,
  projectLaneKey,
} from '../projects/project-lanes.js';
import { ProjectsService } from '../projects/projects.service.js';
import { WorktreeService } from '../projects/worktree.service.js';
import { SessionService } from '../session/session.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { WorkSessionsService } from '../work-sessions/work-sessions.service.js';
import {
  attachmentsToCreateDto,
  saveOrderAttachments,
} from './order-attachments.js';
import {
  buildAuditTrailExport,
  type AuditTrailExport,
} from './audit-export.js';
import type { Project } from '../projects/project.types.js';
import { classifyOrderFailure } from './order-errors.js';
import {
  computeReliabilityMetrics,
  type ReliabilityMetrics,
} from '../metrics/reliability.js';
import type {
  AnswerAskDto,
  ConfirmOrderDto,
  CreateOrderDto,
  DeferOrderDto,
  FileDiff,
  ListOrdersQuery,
  ModelSelection,
  Order,
  OrderChanges,
  OrderExecutionState,
  OrderInbox,
  OrderInboxItem,
  OrderStatus,
  OrderSubAgentRun,
  ProjectActivity,
  ProjectActivityItem,
} from './order.types.js';
import {
  RETRYABLE_ORDER_STATUSES,
  VALID_EXECUTION_TRANSITIONS,
} from './order.types.js';
import {
  formatAskAnswers,
  parseMesaAsk,
  stripMesaAskBlock,
} from './mesa-ask.js';
import { OrdersStore } from './orders.store.js';
import {
  contiguousChain,
  isQueuedOrder,
  laterForeignChange,
  orderTitle,
  pendingDiffDecision,
  sortQueue,
} from './project-queue.js';

const ACTIVE_RETRY_CHILD_STATUSES: OrderStatus[] = [
  'needs_confirmation',
  'accepted_stub',
  'running',
];

const ACTION_ALTERNATIVE_INTENTS = new Set([
  'review',
  'implement',
  'question',
  'commit',
  'push',
  'merge',
  'delete',
  'deploy',
  'unknown',
  'commit e push',
]);

export const ORPHANED_RUN_MESSAGE =
  'Execução interrompida: a API reiniciou. O processo do agente não sobrevive ao restart.';

export const ORPHANED_QUEUE_MESSAGE =
  'Estava na fila quando a API reiniciou e não chegou a executar. Use “Tentar de novo” para enviar outra vez.';

const PROGRESS_FLUSH_MS = 200;

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly logger = new Logger(OrdersService.name);
  /** Provider → epoch ms até quando considerar sem cota (processo da API). */
  private readonly quotaBlockedUntil = new Map<AgentBackendId, number>();
  /** Epoch ms até o qual modelos third-party do Antigravity estão bloqueados. */
  private antigravityThirdPartyBlockedUntil = 0;
  /** Debounce de escrita de progresso (stream de assistantText). */
  private readonly pendingProgress = new Map<string, Order['agentProgress']>();
  private readonly progressFlushTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  /** Sub-agents read-only (research/review); teto de concorrência global. */
  private readonly subAgents = new SubAgentRunner({
    getBackend: (id) => getAgentBackend(id),
    readyBackends: () => listReadyBackendIds(),
    quotaBlocked: () => this.listQuotaBlockedNow(),
    onEvent: (parentOrderId, event) => {
      void this.recordSubAgentEvent(parentOrderId, event);
    },
  });

  constructor(
    private readonly projectsService: ProjectsService,
    private readonly sessionService: SessionService,
    private readonly workSessionsService: WorkSessionsService,
    private readonly settingsService: SettingsService,
    @Optional() private readonly store: OrdersStore = new OrdersStore(),
    @Optional() private readonly buildStore: BuildStore = new BuildStore(),
    @Optional() private readonly lanes: ProjectLanes = new ProjectLanes(),
    @Optional()
    private readonly worktrees: WorktreeService = new WorktreeService(),
  ) {
    this.lanes.onRelease((key) => void this.drainLane(key));
  }

  async onModuleInit(): Promise<void> {
    await this.reclaimOrphanedRuns();
  }

  /**
   * Sub-agents de uma Order em execução: só research/review, somente leitura.
   * O pai segue sendo o único que edita. Rejeições vêm no resultado (não lança).
   */
  async runSubAgents(
    orderId: string,
    requests: SubAgentRequest[],
  ): Promise<SubAgentResult[]> {
    const order = await this.getById(orderId);
    if (order.status !== 'running') {
      throw new ConflictException(
        'Sub-agents só rodam dentro de uma solicitação em execução (running)',
      );
    }
    const project = order.projectSlug
      ? await this.projectsService.getBySlug(order.projectSlug)
      : null;
    if (!project?.localPath) {
      throw new ConflictException(
        'Projeto sem caminho local — sub-agents não podem rodar',
      );
    }
    return this.subAgents.runBatch(
      {
        orderId,
        projectName: project.name,
        localPath: order.worktreePath ?? project.localPath,
        modelSelection: order.modelSelection ?? null,
      },
      requests,
      order.utterance,
    );
  }

  /** Grava o ciclo de vida do sub-agent na Order pai (best-effort). */
  private async recordSubAgentEvent(
    parentOrderId: string,
    event: SubAgentEvent,
  ): Promise<void> {
    const now = new Date().toISOString();
    try {
      await this.store.update((orders) => {
        const index = orders.findIndex((item) => item.id === parentOrderId);
        if (index < 0) return orders;
        const current = this.normalize(orders[index]);
        const runs = [...(current.subAgents ?? [])];
        const key =
          event.type === 'started'
            ? event.subOrderId
            : event.result.subOrderId;
        const at = runs.findIndex((run) => run.subOrderId === key);
        if (event.type === 'started') {
          const run: OrderSubAgentRun = {
            subOrderId: event.subOrderId,
            capability: event.capability,
            provider: event.provider,
            status: 'running',
            task: event.task,
            summary: null,
            startedAt: now,
            finishedAt: null,
          };
          if (at >= 0) runs[at] = run;
          else runs.push(run);
        } else if (at >= 0) {
          runs[at] = {
            ...runs[at],
            status: event.result.status,
            summary: event.result.summary,
            finishedAt: now,
          };
        }
        orders[index] = { ...current, subAgents: runs, updatedAt: now };
        return orders;
      });
    } catch {
      // Visibilidade é best-effort; não derruba o sub-agent.
    }
  }

  /**
   * Solicitações `running` no disco após restart da API não têm processo CLI
   * vivo — marca como failed para a mesa não ficar “Em execução” eternamente.
   */
  async reclaimOrphanedRuns(): Promise<number> {
    let reclaimed = 0;
    const now = new Date().toISOString();
    await this.store.update((orders) => {
      let changed = false;
      const next = orders.map((order) => {
        // Fila não recomeça sozinha: o usuário pode ter fechado a mesa há dias.
        if (isQueuedOrder(order)) {
          reclaimed += 1;
          changed = true;
          return {
            ...order,
            status: 'failed' as const,
            executionState: 'finished' as const,
            queuedAt: null,
            message: ORPHANED_QUEUE_MESSAGE,
            agentSummary: ORPHANED_QUEUE_MESSAGE,
            errorClass: 'transient' as const,
            errorNextStep: 'Use “Tentar de novo” nesta solicitação.',
            updatedAt: now,
          };
        }
        if (order.status !== 'running') return order;
        reclaimed += 1;
        changed = true;
        const classified = classifyOrderFailure({ kind: 'orphan' });
        return {
          ...order,
          status: 'failed' as const,
          executionState: 'finished' as const,
          message: ORPHANED_RUN_MESSAGE,
          agentSummary: ORPHANED_RUN_MESSAGE,
          errorClass: classified.errorClass,
          errorNextStep: classified.errorNextStep,
          agentProgress: null,
          // Sub-agents ainda "running" morreram junto com a API.
          ...(order.subAgents?.some((run) => run.status === 'running')
            ? {
                subAgents: order.subAgents.map((run) =>
                  run.status === 'running'
                    ? {
                        ...run,
                        status: 'cancelled' as const,
                        summary: run.summary ?? ORPHANED_RUN_MESSAGE,
                        finishedAt: now,
                      }
                    : run,
                ),
              }
            : {}),
          updatedAt: now,
        };
      });
      return changed ? next : orders;
    });
    if (reclaimed > 0) {
      this.logger.warn(
        `Reclamados ${reclaimed} solicitação(ões) órfão(s) em running após restart da API`,
      );
    }
    return reclaimed;
  }

  async list(query: ListOrdersQuery = {}): Promise<Order[]> {
    const projectSlug = query.projectSlug?.trim();
    const workSessionId = query.workSessionId?.trim();
    const status = query.status;

    let orders = (await this.store.readAll()).map((order) =>
      this.normalize(order),
    );

    if (workSessionId) {
      orders = orders.filter((item) => item.workSessionId === workSessionId);
    } else if (projectSlug) {
      orders = orders.filter((item) => item.projectSlug === projectSlug);
    }

    if (status) {
      orders = orders.filter((item) => item.status === status);
    }

    return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(id: string): Promise<Order> {
    const orders = await this.store.readAll();
    const order = orders.find((item) => item.id === id);
    if (!order) {
      throw new NotFoundException('Solicitação não encontrada');
    }
    return this.normalize(order);
  }

  /**
   * `options` é só para chamadas internas (ex.: passo de plano): a interpretação
   * vem pronta e a solicitação fica ligada ao passo. Não exposto via HTTP.
   */
  async create(
    dto: CreateOrderDto,
    options: {
      interpretation?: InterpretResponse;
      buildStepRef?: Order['buildStepRef'];
      /** Capability do passo (Modo Construir); Ask deriva do intent. */
      capability?: Capability;
      /** Pin explícito do passo/solicitação (já resolvido). */
      providerPin?: AgentBackendId | null;
      /** Failover automático: não aplica soft-gate de metodologia. */
      skipStageGate?: boolean;
      /** Ligação com a solicitação anterior (retry/failover) — antes do beginExecution. */
      retriedFromOrderId?: string | null;
      quotaFailover?: boolean;
      /**
       * Modelo fixado na solicitação (ex.: failover Antigravity → Gemini).
       * Vale também no modo Inteligente: o roteador não o substitui.
       */
      modelSelectionPin?: ModelSelection | null;
    } = {},
  ): Promise<Order> {
    const attachmentInputs = Array.isArray(dto.attachments)
      ? dto.attachments
      : [];
    let utterance = dto.utterance?.trim() ?? '';
    const source = dto.source ?? 'text';
    const now = new Date().toISOString();
    const orderId = randomUUID();

    if (!utterance && attachmentInputs.length === 0) {
      const classified = classifyOrderFailure({ kind: 'empty' });
      const order = this.normalize({
        id: orderId,
        utterance: '',
        source,
        projectSlug: null,
        intent: null,
        interpretedAction: null,
        confidence: 0,
        risk: 'low',
        reason: 'Solicitação sem conteúdo',
        alternatives: [],
        highImpact: false,
        status: 'error',
        executionState: 'finished',
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
        interpretationErrorCode: 'empty_utterance',
        retriedFromOrderId: null,
        gitBranch: null,
        deferredUntil: null,
        deferReason: null,
        confirmationPrompt: null,
        commitMessage: null,
        message: 'Solicitação vazia',
        agentSummary: null,
        followUps: [],
        agentProgress: null,
        agentUsage: null,
        executionStartedAt: null,
        modelSelection: null,
        agentProvider: null,
        agentRunId: null,
        agentId: null,
        workSessionId: null,
        undoBaseline: null,
        attachments: [],
        decisionAudit: null,
        createdAt: now,
        updatedAt: now,
      });
      await this.store.update((orders) => {
        orders.push(order);
        return orders;
      });
      return order;
    }

    if (!utterance && attachmentInputs.length > 0) {
      utterance = 'Analise os arquivos anexados a esta solicitação.';
    }

    const attachments = await saveOrderAttachments(orderId, attachmentInputs);

    const projects = await this.projectsService.list();
    // Modo da mesa no momento do envio: Inteligente deixa o roteador escolher
    // agente e modelo, então nada herdado do chip manual/pai pode travar isso.
    const { mode: routingMode } = await this.sessionService.getRouting();
    const inheritFromId = dto.inheritFromOrderId?.trim() || null;
    let inheritedParent: Order | null = null;
    if (inheritFromId) {
      inheritedParent = this.normalize(
        await this.getById(inheritFromId).catch(() => {
          throw new BadRequestException(
            'Solicitação pai (inheritFromOrderId) não encontrada',
          );
        }),
      );
    }

    const explicitProjectSlug =
      dto.projectSlug?.trim() ||
      inheritedParent?.projectSlug?.trim() ||
      null;
    let explicitWorkSessionId =
      dto.workSessionId?.trim() ||
      inheritedParent?.workSessionId?.trim() ||
      null;

    // Próximo passo: alinha chip da mesa ao modelo/provider que já funcionou.
    // No modo Inteligente os chips manuais ficam como estão.
    if (inheritedParent && routingMode === 'manual') {
      const parentProvider = asAgentBackendId(
        inheritedParent.agentProvider ?? inheritedParent.providerPin,
      );
      if (parentProvider) {
        await this.sessionService.setAgentProvider(parentProvider);
        if (inheritedParent.modelSelection?.id) {
          const { models } = await listProviderModels(parentProvider);
          const sanitized =
            sanitizePreferredSelection(
              inheritedParent.modelSelection,
              models,
            ) ?? inheritedParent.modelSelection;
          await this.sessionService.setModelSelection(sanitized);
        }
      } else if (inheritedParent.modelSelection?.id) {
        await this.sessionService.setModelSelection(
          inheritedParent.modelSelection,
        );
      }
    }

    let contextProjectSlug = explicitProjectSlug;
    if (!contextProjectSlug && explicitWorkSessionId) {
      try {
        const ws = await this.workSessionsService.getById(
          explicitWorkSessionId,
        );
        contextProjectSlug = ws.projectSlug;
      } catch {
        explicitWorkSessionId = null;
      }
    }
    if (!contextProjectSlug) {
      contextProjectSlug = await this.sessionService.getActiveProjectSlug();
    }

    const hasExplicitContext = Boolean(
      explicitProjectSlug || explicitWorkSessionId,
    );

    let interpreted =
      options.interpretation ??
      (await interpretUtterance({
        utterance,
        source,
        activeProjectSlug: contextProjectSlug,
        projects: projects.map((project) => ({
          slug: project.slug,
          name: project.name,
          speakableAlias: project.speakableAlias,
        })),
      }));

    // Texto da solicitação nunca troca de projeto: contexto da mesa vence.
    if (
      contextProjectSlug &&
      projects.some((project) => project.slug === contextProjectSlug)
    ) {
      interpreted = { ...interpreted, projectSlug: contextProjectSlug };
    }

    // Branch atual roda em paralelo com work session/settings (nunca rejeita).
    const gitBranchPromise = this.resolveGitBranch(interpreted.projectSlug);

    let workSessionId: string | null = explicitWorkSessionId;
    if (interpreted.projectSlug) {
      if (workSessionId) {
        const ws = await this.workSessionsService.getById(workSessionId);
        if (ws.projectSlug !== interpreted.projectSlug) {
          workSessionId = null;
        }
      }
      if (!workSessionId) {
        if (hasExplicitContext) {
          workSessionId = await this.resolveWorkSessionForProject(
            interpreted.projectSlug,
            null,
          );
        } else {
          const ws = await this.workSessionsService.ensureActiveForProject(
            interpreted.projectSlug,
          );
          workSessionId = ws.id;
        }
      }
      // Só reforça o projeto já ativo/explícito — não abre outro via utterance.
      if (
        !contextProjectSlug ||
        interpreted.projectSlug === contextProjectSlug
      ) {
        await this.sessionService.touchProject(
          interpreted.projectSlug,
          workSessionId,
        );
      }
    }

    const worktree = interpreted.projectSlug
      ? await this.sessionWorktree(workSessionId)
      : null;

    const settings = await this.settingsService.get();
    let status = interpreted.status;
    let confirmationPrompt = interpreted.confirmationPrompt ?? null;
    let message = interpreted.message ?? null;
    let executionState = this.executionStateForStatus(status);

    // Flag desligada: dispensa gates “soft” (alto impacto, baixa confiança,
    // unknown → vira pergunta, stage gate). Continua pedindo confirmação só
    // quando falta projeto/catálogo — senão a mesa não sabe onde executar.
    const confirmationsRelaxed = !settings.requireHighImpactConfirmation;
    const dispensableCodes = new Set([
      'high_impact_gate',
      'low_confidence',
      'unknown_intent',
    ]);
    let dispensedSoftGate = false;
    let resolvedIntent = interpreted.intent;
    let resolvedInterpretedAction =
      interpreted.interpretedAction ?? interpreted.intent;
    let interpretationErrorCode = interpreted.interpretationErrorCode ?? null;
    if (
      status === 'needs_confirmation' &&
      confirmationsRelaxed &&
      interpreted.projectSlug &&
      dispensableCodes.has(interpreted.interpretationErrorCode ?? '')
    ) {
      status = 'accepted_stub';
      confirmationPrompt = null;
      message = 'Confirmação dispensada nas configurações.';
      executionState = this.executionStateForStatus(status);
      dispensedSoftGate = true;
      if (interpreted.interpretationErrorCode === 'unknown_intent') {
        resolvedIntent = 'question';
        resolvedInterpretedAction = 'question';
      }
      interpretationErrorCode = null;
    }

    // Soft-gate da metodologia: só com confirmações ligadas.
    if (
      status === 'accepted_stub' &&
      interpreted.projectSlug &&
      !options.buildStepRef &&
      !options.skipStageGate &&
      !confirmationsRelaxed &&
      !dispensedSoftGate
    ) {
      const project = await this.projectsService.getBySlug(interpreted.projectSlug);
      const allow = allowForIntent(resolvedIntent);
      if (project && allow) {
        const stage = getStage(project.methodologyId, project.currentStageId);
        if (stage && !stageAllows(stage, allow)) {
          status = 'needs_confirmation';
          confirmationPrompt = stageGateMessage(stage, allow);
          message = confirmationPrompt;
          interpretationErrorCode = 'stage_gate';
          executionState = this.executionStateForStatus(status);
        }
      }
    }
    let commitMessage: string | null = null;
    if (utteranceAsksCommit(resolvedIntent)) {
      let localPath: string | null = null;
      if (interpreted.projectSlug) {
        const project = await this.projectsService.getBySlug(
          interpreted.projectSlug,
        );
        localPath = worktree?.cwd ?? project?.localPath ?? null;
      }
      commitMessage = await proposeCommitMessage(localPath, utterance);
      if (confirmationPrompt && commitMessage) {
        confirmationPrompt = `${confirmationPrompt}\nMensagem: ${commitMessage}`;
      }
    }

    let order = this.normalize({
      id: orderId,
      utterance,
      source: interpreted.source,
      projectSlug: interpreted.projectSlug,
      intent: resolvedIntent,
      interpretedAction: resolvedInterpretedAction,
      confidence: interpreted.confidence,
      risk: interpreted.risk ?? (interpreted.highImpact ? 'high' : 'medium'),
      reason: interpreted.reason ?? null,
      alternatives: dispensedSoftGate ? [] : (interpreted.alternatives ?? []),
      highImpact: interpreted.highImpact,
      highImpactSource: highImpactSourceFromIntent(
        resolvedIntent,
        interpreted.highImpact,
      ),
      status,
      executionState,
      errorClass:
        interpreted.status === 'error'
          ? classifyOrderFailure({
              kind:
                interpreted.interpretationErrorCode === 'unknown_project'
                  ? 'no_project'
                  : interpreted.interpretationErrorCode === 'empty_utterance'
                    ? 'empty'
                    : 'ambiguity',
            }).errorClass
          : null,
      errorNextStep:
        interpreted.status === 'error'
          ? classifyOrderFailure({
              kind:
                interpreted.interpretationErrorCode === 'unknown_project'
                  ? 'no_project'
                  : interpreted.interpretationErrorCode === 'empty_utterance'
                    ? 'empty'
                    : 'ambiguity',
            }).errorNextStep
          : null,
      interpretationErrorCode,
      retriedFromOrderId: options.retriedFromOrderId ?? null,
      quotaFailover: Boolean(options.quotaFailover),
      gitBranch: worktree
        ? await getCurrentBranch(worktree.cwd)
        : await gitBranchPromise,
      worktreePath: worktree?.cwd ?? null,
      deferredUntil: null,
      deferReason: null,
      confirmationPrompt,
      commitMessage,
      message,
      agentSummary: null,
      followUps: [],
      agentProgress: null,
      agentUsage: null,
      executionStartedAt: null,
      modelSelection:
        options.modelSelectionPin ??
        (routingMode === 'smart'
          ? null
          : (inheritedParent?.modelSelection ?? null)),
      agentProvider: inheritedParent?.agentProvider ?? null,
      routing: null,
      routingMode,
      modelRouting: null,
      routeCapability: options.capability ?? null,
      providerPin:
        options.providerPin ??
        (routingMode === 'smart'
          ? null
          : asAgentBackendId(
              inheritedParent?.providerPin ?? inheritedParent?.agentProvider,
            )) ??
        parseOrderProviderPin(utterance),
      agentRunId: null,
      agentId: null,
      workSessionId,
      undoBaseline: null,
      attachments,
      decisionAudit: null,
      buildStepRef: options.buildStepRef ?? null,
      createdAt: now,
      updatedAt: now,
    });

    await this.store.update((orders) => {
      orders.push(order);
      return orders;
    });

    if (order.status === 'accepted_stub') {
      order = await this.beginExecution(order.id, order);
    }

    return order;
  }

  async exportAuditTrail(filters: {
    from?: string | null;
    to?: string | null;
    projectSlug?: string | null;
  } = {}): Promise<AuditTrailExport> {
    const orders = (await this.store.readAll()).map((order) =>
      this.normalize(order),
    );
    return buildAuditTrailExport(orders, filters);
  }

  async reliabilityMetrics(filters: {
    from?: string | null;
    to?: string | null;
    projectSlug?: string | null;
  } = {}): Promise<ReliabilityMetrics> {
    const orders = (await this.store.readAll()).map((order) =>
      this.normalize(order),
    );
    return computeReliabilityMetrics(orders, filters);
  }

  /** Inbox multi-projeto: confirmações, erros e adiados, ordenados por prioridade. */
  async inbox(): Promise<OrderInbox> {
    const now = Date.now();
    const orders = (await this.store.readAll()).map((order) =>
      this.normalize(order),
    );

    const pending = orders.filter((order) =>
      this.isInboxCandidate(order, now),
    );

    const items: OrderInboxItem[] = pending.map((order) => {
      const isDeferred = this.isStillDeferred(order, now);
      return {
        ...order,
        isDeferred,
        priority: this.inboxPriority(order, isDeferred),
      };
    });

    items.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    const groupMap = new Map<string | null, OrderInboxItem[]>();
    for (const item of items) {
      const key = item.projectSlug;
      const list = groupMap.get(key) ?? [];
      list.push(item);
      groupMap.set(key, list);
    }

    const groups = Array.from(groupMap.entries()).map(
      ([projectSlug, groupItems]) => ({
        projectSlug,
        items: groupItems,
      }),
    );

    // Projetos com maior prioridade no topo (max do grupo).
    groups.sort((a, b) => {
      const pa = a.items[0]?.priority ?? 0;
      const pb = b.items[0]?.priority ?? 0;
      if (pb !== pa) return pb - pa;
      return (a.projectSlug ?? '').localeCompare(b.projectSlug ?? '');
    });

    return { groups, total: items.length };
  }

  /**
   * Esvazia a inbox: confirmações pendentes → rejected;
   * falhas/erros → cancelled (dispensados). Não executa nada.
   */
  async clearInbox(): Promise<{
    cleared: number;
    rejected: number;
    dismissed: number;
  }> {
    let rejected = 0;
    let dismissed = 0;
    const decidedAt = new Date().toISOString();
    const recordAudit = (await this.settingsService.get()).recordDecisionAudit;

    await this.store.update(async (orders) => {
      const now = Date.now();
      for (let index = 0; index < orders.length; index++) {
        const current = this.normalize(orders[index]);
        if (!this.isInboxCandidate(current, now)) continue;

        if (current.status === 'needs_confirmation') {
          orders[index] = {
            ...current,
            status: 'rejected',
            executionState: 'finished',
            confirmationPrompt: null,
            deferredUntil: null,
            deferReason: null,
            message: 'Rejeitado ao limpar a inbox',
            decisionAudit: recordAudit
              ? this.buildDecisionAudit({
                  action: 'reject',
                  decidedAt,
                  order: current,
                  projectSlug: current.projectSlug,
                  workSessionId: current.workSessionId,
                })
              : (current.decisionAudit ?? null),
            updatedAt: decidedAt,
          };
          rejected += 1;
          continue;
        }

        if (current.status === 'failed' || current.status === 'error') {
          orders[index] = {
            ...current,
            status: 'cancelled',
            executionState: 'finished',
            message: current.message?.trim()
              ? `${current.message.trim()} · Dispensado da inbox`
              : 'Dispensado da inbox',
            updatedAt: decidedAt,
          };
          dismissed += 1;
        }
      }
      return orders;
    });

    // Recusar um diff pendente pode ter destravado filas.
    if (rejected > 0) void this.drainAllLanes();

    return { cleared: rejected + dismissed, rejected, dismissed };
  }

  async defer(id: string, body: DeferOrderDto = {}): Promise<Order> {
    const minutesRaw = body.minutes ?? 60;
    const minutes = Math.min(Math.max(Math.floor(minutesRaw), 5), 24 * 60);
    const reason = body.reason?.trim() || null;
    const deferredUntil = new Date(Date.now() + minutes * 60_000).toISOString();

    const updatedList = await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException('Solicitação não encontrada');
      }
      const current = this.normalize(orders[index]);
      if (current.status !== 'needs_confirmation') {
        throw new ConflictException(
          'Só é possível adiar solicitações em needs_confirmation',
        );
      }
      orders[index] = {
        ...current,
        deferredUntil,
        deferReason: reason ?? `Adiado por ${minutes} min`,
        message: `Adiado até ${new Date(deferredUntil).toLocaleString('pt-BR')}`,
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });

    return this.normalize(updatedList.find((item) => item.id === id)!);
  }

  /**
   * Reenvia a mesma solicitação (texto + anexos + contexto) como um novo Order.
   * Idempotente: se já existe filho ativo deste retry, devolve o existente.
   * Se o original era passo do plano (`buildStepRef`), o filho herda o vínculo
   * e entra em `orderIds` do passo — assim o plano avança quando concluir.
   */
  async retry(id: string): Promise<Order> {
    const current = await this.getById(id);
    if (!RETRYABLE_ORDER_STATUSES.includes(current.status)) {
      throw new BadRequestException(
        'Só é possível tentar de novo solicitações que falharam, deram erro, foram canceladas ou rejeitadas.',
      );
    }
    const utterance = current.utterance?.trim() ?? '';
    if (!utterance && current.attachments.length === 0) {
      throw new BadRequestException('Solicitação original está vazia.');
    }

    const existingChild = (await this.store.readAll())
      .map((order) => this.normalize(order))
      .find(
        (order) =>
          order.retriedFromOrderId === id &&
          (ACTIVE_RETRY_CHILD_STATUSES.includes(order.status) ||
            order.executionState === 'retrying' ||
            order.executionState === 'processing' ||
            order.executionState === 'waiting_confirmation' ||
            order.status === 'done' ||
            order.status === 'running'),
      );
    if (existingChild) {
      if (current.buildStepRef) {
        if (!existingChild.buildStepRef) {
          await this.patchOrder(existingChild.id, {
            buildStepRef: current.buildStepRef,
          });
        }
        await this.linkOrderToBuildStep(current.buildStepRef, existingChild.id);
      }
      return existingChild;
    }

    const attachments = await attachmentsToCreateDto(current.attachments);
    const buildStepRef = current.buildStepRef ?? null;
    // Solicitações antigos sem projeto: herda sticky da sessão no retry.
    const stickySlug =
      current.projectSlug ??
      (await this.sessionService.getActiveProjectSlug());
    const created = await this.create(
      {
        utterance:
          utterance || 'Analise os arquivos anexados a esta solicitação.',
        source: current.source,
        projectSlug: stickySlug,
        workSessionId: current.workSessionId,
        attachments,
      },
      {
        retriedFromOrderId: id,
        ...(buildStepRef
          ? {
              buildStepRef,
              capability: current.routeCapability ?? undefined,
              providerPin: current.providerPin ?? null,
              interpretation: {
                projectSlug: stickySlug,
                intent: current.intent ?? 'implement',
                interpretedAction:
                  current.interpretedAction ?? current.intent ?? 'implement',
                confidence: current.confidence || 1,
                risk: current.risk ?? (current.highImpact ? 'high' : 'low'),
                reason: 'Retry de passo do plano confirmado',
                alternatives: [],
                highImpact: current.highImpact,
                status: current.highImpact
                  ? 'needs_confirmation'
                  : 'accepted_stub',
                confirmationPrompt: current.highImpact
                  ? (current.confirmationPrompt ?? current.message)
                  : null,
                message: null,
                source: current.source,
                interpretationErrorCode: current.highImpact
                  ? 'high_impact_gate'
                  : null,
              },
            }
          : {}),
      },
    );

    await this.copyChangesSnapshotsToChild(id, created.id);

    if (buildStepRef) {
      await this.linkOrderToBuildStep(buildStepRef, created.id);
    }

    if (
      created.status !== 'running' &&
      created.status !== 'done' &&
      !isQueuedOrder(created) &&
      (created.executionState === 'processing' ||
        created.executionState === 'waiting_confirmation')
    ) {
      return this.patchOrder(created.id, {
        executionState: 'retrying',
        message: created.message ?? 'Tentando de novo…',
      });
    }
    return created;
  }

  /** Anexa a solicitação ao passo do BuildGoal (último orderIds = status do passo). */
  private async linkOrderToBuildStep(
    ref: { goalId: string; stepId: string },
    orderId: string,
  ): Promise<void> {
    await this.buildStore.update((goals) => {
      const index = goals.findIndex((goal) => goal.id === ref.goalId);
      if (index < 0) return goals;
      const goal = goals[index];
      const step = goal.steps.find((item) => item.id === ref.stepId);
      if (!step || step.orderIds.includes(orderId)) return goals;
      const now = new Date().toISOString();
      goals[index] = {
        ...goal,
        updatedAt: now,
        steps: goal.steps.map((item) =>
          item.id === ref.stepId
            ? { ...item, orderIds: [...item.orderIds, orderId] }
            : item,
        ),
      };
      return goals;
    });
  }

  /** Solicitações ligados a um passo (inclui retries), do mais antigo ao mais novo. */
  async listOrdersForBuildStep(
    goalId: string,
    stepId: string,
  ): Promise<Order[]> {
    return (await this.store.readAll())
      .map((order) => this.normalize(order))
      .filter(
        (order) =>
          order.buildStepRef?.goalId === goalId &&
          order.buildStepRef?.stepId === stepId,
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async confirm(
    id: string,
    body: ConfirmOrderDto = {},
  ): Promise<Order> {
    if (body.confirmed === false) {
      return this.reject(id);
    }
    const overrideSlug = body.projectSlug?.trim() || null;
    const overrideCommitMessage = body.commitMessage?.trim() || null;
    const selectedAlternative = body.selectedAlternative?.trim() || null;
    const settings = await this.settingsService.get();

    await this.store.update(async (orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException('Solicitação não encontrada');
      }

      const current = this.normalize(orders[index]);
      if (current.status !== 'needs_confirmation') {
        throw new ConflictException(
          'Só é possível confirmar solicitações em needs_confirmation',
        );
      }
      if (current.userAsk) {
        throw new ConflictException(
          'Esta solicitação pede respostas estruturadas — use o formulário da etapa (answer-ask).',
        );
      }

      const resolvedAlt = await this.resolveSelectedAlternative(
        selectedAlternative,
        current,
      );

      let projectSlug =
        overrideSlug ?? resolvedAlt.projectSlug ?? current.projectSlug;
      if (!projectSlug) {
        projectSlug = await this.sessionService.getActiveProjectSlug();
      }
      if (!projectSlug) {
        throw new ConflictException(
          'Selecione um projeto antes de confirmar esta solicitação',
        );
      }
      const project = await this.projectsService.getBySlug(projectSlug);
      if (!project) {
        throw new ConflictException(`Projeto não encontrado: ${projectSlug}`);
      }

      const workSessionId = await this.resolveWorkSessionForProject(
        projectSlug,
        current.projectSlug === projectSlug ? current.workSessionId : null,
      );

      const decidedAt = new Date().toISOString();
      const decisionAudit = settings.recordDecisionAudit
        ? this.buildDecisionAudit({
            action: 'confirm',
            decidedAt,
            order: {
              ...current,
              interpretedAction:
                resolvedAlt.interpretedAction ?? current.interpretedAction,
              reason: selectedAlternative
                ? `Alternativa escolhida: ${selectedAlternative}`
                : current.reason,
            },
            projectSlug,
            workSessionId,
          })
        : current.decisionAudit ?? null;

      // Diff já aplicado: aceite só mantém as mudanças (não reexecuta o agente).
      if (current.interpretationErrorCode === 'high_impact_diff_gate') {
        orders[index] = {
          ...current,
          projectSlug,
          workSessionId,
          intent: resolvedAlt.intent ?? current.intent,
          interpretedAction:
            resolvedAlt.interpretedAction ?? current.interpretedAction,
          status: 'done',
          executionState: 'finished',
          confirmationPrompt: null,
          deferredUntil: null,
          deferReason: null,
          message: 'Alterações mantidas após confirmação do diff.',
          decisionAudit,
          updatedAt: decidedAt,
        };
        return orders;
      }

      const nextState = this.transitionExecutionState(
        current.executionState,
        'processing',
        current.id,
      );

      orders[index] = {
        ...current,
        projectSlug,
        workSessionId,
        intent: resolvedAlt.intent ?? current.intent,
        interpretedAction:
          resolvedAlt.interpretedAction ?? current.interpretedAction,
        status: 'accepted_stub',
        executionState: nextState,
        confirmationPrompt: null,
        deferredUntil: null,
        deferReason: null,
        commitMessage:
          overrideCommitMessage || current.commitMessage || null,
        message: selectedAlternative
          ? `Confirmado com alternativa “${selectedAlternative}” (${projectSlug})`
          : `Confirmado pelo usuário (${projectSlug})`,
        decisionAudit,
        updatedAt: decidedAt,
      };
      return orders;
    });

    const confirmed = await this.getById(id);
    if (confirmed.projectSlug) {
      await this.sessionService.touchProject(
        confirmed.projectSlug,
        confirmed.workSessionId,
      );
    }
    // Diff já aplicado: done sem reexecutar; atualiza continuidade da sessão.
    if (
      confirmed.status === 'done' &&
      confirmed.interpretationErrorCode === 'high_impact_diff_gate'
    ) {
      if (confirmed.workSessionId && confirmed.agentSummary?.trim()) {
        try {
          await this.workSessionsService.appendContextFromOrder(
            confirmed.workSessionId,
            confirmed.utterance ?? '',
            confirmed.agentSummary,
          );
        } catch (err) {
          this.logger.warn(
            `Falha ao atualizar contextSummary após aceite do diff ${id}`,
            err as Error,
          );
        }
      }
      // A decisão saiu da frente: quem esperava pode começar.
      void this.drainOrderLane(confirmed);
      return confirmed;
    }
    return this.beginExecution(id);
  }

  async cancel(id: string): Promise<Order> {
    // Na fila: nada rodou ainda, é só tirar da espera.
    const dequeued = await this.patchOrderIf(id, isQueuedOrder, {
      status: 'cancelled',
      executionState: 'finished',
      message: 'Removida da fila antes de começar — nada foi alterado.',
    });
    if (dequeued.applied) return dequeued.order;

    const current = dequeued.order;
    if (current.status !== 'running') {
      throw new ConflictException(
        'Só é possível parar solicitações em execução ou na fila',
      );
    }

    this.clearProgressDebounce(id);
    const cancelled = await this.patchOrder(id, {
      status: 'cancelled',
      executionState: 'finished',
      message: 'Execução interrompida pelo usuário.',
      agentSummary: 'Parado pelo usuário.',
      agentProgress: null,
    });

    const backend = getAgentBackend(cancelled.agentProvider);
    try {
      await backend.cancel(id);
    } catch (error) {
      this.logger.warn(
        `Falha ao cancelar run ${backend.id} da solicitação ${id}`,
        error as Error,
      );
    }
    await this.subAgents.cancelAll(id);
    this.subAgents.forget(id);
    // Login CLI direto (e qualquer spawn em cli-process) usa o mesmo mapa.
    try {
      await cancelCliBackend(id);
    } catch {
      // best-effort
    }

    // Sessão do provider inchada após cancel → próxima solicitação começa limpa.
    if (cancelled.workSessionId) {
      try {
        await this.workSessionsService.setProviderSession(
          cancelled.workSessionId,
          null,
        );
      } catch {
        // best-effort
      }
    }

    return cancelled;
  }

  async undo(id: string): Promise<Order> {
    const current = await this.getById(id);
    if (current.status !== 'done') {
      throw new ConflictException(
        'Só é possível desfazer a solicitação concluída mais recente (done)',
      );
    }
    if (!current.undoBaseline) {
      throw new ConflictException(
        'Esta solicitação não tem snapshot para desfazer — não é seguro restaurar o código',
      );
    }
    if (!current.projectSlug) {
      throw new ConflictException('Solicitação sem projeto');
    }

    const latestDone = (await this.list()).find((item) => {
      if (item.status !== 'done') return false;
      if (current.workSessionId) {
        return item.workSessionId === current.workSessionId;
      }
      return (
        item.projectSlug === current.projectSlug && !item.workSessionId
      );
    });
    if (!latestDone || latestDone.id !== current.id) {
      throw new ConflictException(
        'Só a solicitação concluída mais recente desta sessão pode ser desfeita',
      );
    }

    const project = await this.projectsService.getBySlug(current.projectSlug);
    if (!project?.localPath) {
      throw new ConflictException(
        'Projeto sem caminho local — não é possível desfazer',
      );
    }

    const baseline = current.undoBaseline;
    const localPath = current.worktreePath ?? project.localPath;
    return this.lanes.runExclusive(localPath, 'desfazer', async () => {
      // O snapshot é da pasta inteira: restaurar apagaria o que outra sessão fez
      // depois. Na mesma sessão, “última concluída” já garante a ordem.
      const later = laterForeignChange(
        (await this.laneOrders(projectLaneKey(localPath))).filter(
          (item) =>
            item.id === id || item.workSessionId !== current.workSessionId,
        ),
        current,
      );
      if (later) {
        throw new ConflictException(
          `Outra sessão alterou este projeto depois desta solicitação (“${orderTitle(later)}”). Desfazer apagaria esse trabalho — desfaça aquela primeiro ou peça a reversão ao agente.`,
        );
      }

      if (await hasIntegrationSince(localPath, baseline)) {
        throw new ConflictException(
          'Uma cópia isolada foi integrada depois desta solicitação. Desfazer apagaria esse trabalho — peça a reversão ao agente.',
        );
      }

      const result = await restoreUndoBaseline(localPath, baseline, {
        orderId: current.id,
      });
      if (!result.ok) {
        throw new ConflictException(result.summary);
      }

      const recoveryNote = result.recoveryRef
        ? `\nRecuperação disponível: ${result.recoveryRef}`
        : '';

      return this.patchOrder(id, {
        status: 'undone',
        message: 'Alterações desta solicitação desfeitas no código (com snapshot de recuperação).',
        agentSummary: [
          current.agentSummary?.trim(),
          '',
          '—',
          result.summary + recoveryNote,
        ]
          .filter((part) => part !== undefined)
          .join('\n')
          .trim(),
        undoBaseline: null,
      });
    });
  }

  /** Arquivos que o agente alterou nesta solicitação (árvore para o painel da Ask). */
  async changes(id: string): Promise<OrderChanges> {
    const order = this.normalize(await this.getById(id));
    const inherited = Boolean(order.retriedFromOrderId);
    const resolved = await this.resolveChangeRange(id);
    if ('reason' in resolved) {
      return {
        available: false,
        reason: resolved.reason,
        live: false,
        inherited,
        files: [],
        total: 0,
        additions: 0,
        deletions: 0,
      };
    }
    try {
      const all = await listChangedFilesBetween(
        resolved.cwd,
        resolved.from,
        resolved.to,
      );
      return {
        available: true,
        reason: null,
        live: resolved.live,
        inherited,
        files: all.slice(0, MAX_CHANGED_FILES),
        total: all.length,
        additions: all.reduce((sum, f) => sum + (f.additions ?? 0), 0),
        deletions: all.reduce((sum, f) => sum + (f.deletions ?? 0), 0),
      };
    } catch (error) {
      return {
        available: false,
        reason:
          error instanceof Error
            ? error.message
            : 'Não foi possível listar os arquivos alterados',
        live: resolved.live,
        inherited,
        files: [],
        total: 0,
        additions: 0,
        deletions: 0,
      };
    }
  }

  /** Patch de um arquivo alterado pelo agente nesta solicitação. */
  async changeDiff(id: string, filePath: string): Promise<FileDiff> {
    const target = filePath?.trim();
    if (!target) throw new BadRequestException('Informe o caminho do arquivo');
    const resolved = await this.resolveChangeRange(id);
    if ('reason' in resolved) throw new ConflictException(resolved.reason);
    const files = await listChangedFilesBetween(
      resolved.cwd,
      resolved.from,
      resolved.to,
    );
    const file = files.find((item) => item.path === target);
    if (!file) {
      throw new NotFoundException('Arquivo não foi alterado nesta solicitação');
    }
    return diffFileBetween(
      resolved.cwd,
      resolved.from,
      resolved.to,
      file.path,
      file.oldPath,
    );
  }

  /**
   * Base da cadeia retry/failover (raiz mais antiga).
   * Assim o diff acumula o que a solicitação que falhou já tinha escrito.
   */
  private async findChainChangesBase(order: Order): Promise<string | null> {
    if (!order.retriedFromOrderId) return order.changesBaseTree ?? null;
    const chain = await this.contiguousChainOf(order);
    // Da mais nova para a mais antiga: a última com snapshot é a raiz.
    return (
      chain.findLast((item) => item.changesBaseTree)?.changesBaseTree ?? null
    );
  }

  /**
   * Snapshot final mais próximo: a própria solicitação, senão o pai (falha anterior).
   */
  private async findNearestChangesResult(order: Order): Promise<string | null> {
    if (order.changesResultTree) return order.changesResultTree;
    if (!order.retriedFromOrderId) return null;
    const chain = await this.contiguousChainOf(order);
    return (
      chain.find((item) => item.changesResultTree)?.changesResultTree ?? null
    );
  }

  /** Copia base+resultado do pai para o filho (UI já mostra o diff acumulado). */
  private async copyChangesSnapshotsToChild(
    parentId: string,
    childId: string,
  ): Promise<void> {
    const parent = this.normalize(await this.getById(parentId));
    const child = await this.getById(childId);
    // Outra solicitação mexeu no projeto entre as duas: o filho começa do zero.
    const chain = await this.contiguousChainOf(child);
    if (!chain.some((item) => item.id === parentId)) return;
    const base =
      (await this.findChainChangesBase(parent)) ?? parent.changesBaseTree;
    const result = parent.changesResultTree ?? null;
    if (!base && !result) return;
    await this.patchOrder(childId, {
      changesBaseTree: base,
      changesResultTree: result,
    });
  }

  private async resolveChangeRange(
    id: string,
  ): Promise<
    | { cwd: string; from: string; to: string; live: boolean }
    | { reason: string }
  > {
    const order = await this.getById(id);
    if (!order.projectSlug) return { reason: 'Solicitação sem projeto.' };
    const project = await this.projectsService.getBySlug(order.projectSlug);
    if (!project?.localPath) {
      return { reason: 'Projeto sem caminho local.' };
    }

    const from = await this.findChainChangesBase(order);
    if (!from) {
      const notRun =
        !order.executionStartedAt ||
        order.status === 'needs_confirmation' ||
        order.status === 'rejected';
      return {
        reason: notRun
          ? 'O agente ainda não executou esta solicitação.'
          : 'Sem snapshot de arquivos para esta solicitação (executada antes do rastreio ou fora de um repositório git).',
      };
    }

    // Em execução: base da cadeia → worktree ao vivo (inclui o que falhou).
    if (order.status === 'running') {
      const now = await captureWorktreeTree(
        order.worktreePath ?? project.localPath,
      ).catch(() => null);
      if (!now) {
        return { reason: 'Não foi possível ler o working tree agora.' };
      }
      return {
        cwd: project.localPath,
        from,
        to: now,
        live: true,
      };
    }

    // Concluído / falhou / filho ainda sem run: resultado próprio ou do pai.
    // A cópia isolada divide os objetos git com o projeto, então o diff continua
    // disponível a partir dele mesmo depois que ela é removida.
    const to = await this.findNearestChangesResult(order);
    if (!to) {
      return { reason: 'Snapshot final da execução indisponível.' };
    }
    return {
      cwd: project.localPath,
      from,
      to,
      live: false,
    };
  }

  /**
   * Após edição manual na mesa: atualiza o snapshot final da solicitação
   * para o worktree atual (diff/lista passam a incluir o save).
   */
  async refreshChangesResultTree(id: string): Promise<Order> {
    const order = await this.getById(id);
    if (!order.projectSlug) {
      throw new ConflictException('Solicitação sem projeto.');
    }
    if (!order.changesBaseTree) {
      throw new ConflictException('Solicitação sem snapshot de alterações.');
    }
    const project = await this.projectsService.getBySlug(order.projectSlug);
    if (!project?.localPath) {
      throw new ConflictException('Projeto sem caminho local.');
    }
    // Com outro agente gravando, o snapshot misturaria o trabalho dele neste diff.
    const folder = order.worktreePath ?? project.localPath;
    const holder = this.lanes.holder(projectLaneKey(folder));
    if (holder?.kind === 'order' && holder.orderId !== id) return order;
    const tree = await this.captureResultTree(folder);
    if (!tree) {
      throw new ConflictException('Não foi possível ler o working tree.');
    }
    return this.patchOrder(id, { changesResultTree: tree });
  }

  private async captureResultTree(localPath: string): Promise<string | null> {
    try {
      return await captureWorktreeTree(localPath);
    } catch (error) {
      this.logger.warn(
        `Falha ao capturar árvore final (${localPath}): ${String(error)}`,
      );
      return null;
    }
  }

  async reject(id: string): Promise<Order> {
    const current = this.normalize(await this.getById(id));
    if (current.status !== 'needs_confirmation') {
      throw new ConflictException(
        'Só é possível rejeitar solicitações em needs_confirmation',
      );
    }

    // Diff gate: recusar = desfazer working tree ao baseline desta solicitação.
    if (
      current.interpretationErrorCode === 'high_impact_diff_gate' &&
      current.undoBaseline &&
      current.projectSlug
    ) {
      const project = await this.projectsService.getBySlug(current.projectSlug);
      const localPath = current.worktreePath ?? project?.localPath;
      const baseline = current.undoBaseline;
      // Cópia isolada já removida: as alterações foram junto, resta registrar.
      const gone =
        Boolean(current.worktreePath) && !existsSync(current.worktreePath!);
      if (localPath && !gone) {
        // Restaura e grava a recusa com a pasta reservada; ao soltar, a fila anda.
        return this.lanes.runExclusive(
          localPath,
          'recusar e desfazer as alterações',
          async () => {
            const later = laterForeignChange(
              await this.laneOrders(projectLaneKey(localPath)),
              current,
            );
            if (later) {
              throw new ConflictException(
                `Outra solicitação alterou este projeto depois desta (“${orderTitle(later)}”). Desfazer apagaria esse trabalho — confirme para manter e peça a reversão ao agente.`,
              );
            }
            if (await hasIntegrationSince(localPath, baseline)) {
              throw new ConflictException(
                'Uma cópia isolada foi integrada depois desta solicitação. Desfazer apagaria esse trabalho — confirme para manter e peça a reversão ao agente.',
              );
            }
            const undo = await restoreUndoBaseline(localPath, baseline, {
              orderId: id,
            });
            if (!undo.ok) {
              throw new ConflictException(
                `Não foi possível desfazer as alterações ao recusar: ${undo.summary}`,
              );
            }
            return this.markRejected(id, undo.summary);
          },
        );
      }
    }

    return this.markRejected(id, null);
  }

  private async markRejected(
    id: string,
    undoSummary: string | null,
  ): Promise<Order> {
    const updatedList = await this.store.update(async (orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException('Solicitação não encontrada');
      }

      const row = this.normalize(orders[index]);
      if (row.status !== 'needs_confirmation') {
        throw new ConflictException(
          'Só é possível rejeitar solicitações em needs_confirmation',
        );
      }

      const decidedAt = new Date().toISOString();
      orders[index] = {
        ...row,
        status: 'rejected',
        executionState: 'finished',
        confirmationPrompt: null,
        changesReverted: Boolean(undoSummary),
        message: undoSummary
          ? `Rejeitado — alterações desfeitas. ${undoSummary}`
          : 'Rejeitado pelo usuário',
        decisionAudit: (await this.settingsService.get()).recordDecisionAudit
          ? this.buildDecisionAudit({
              action: 'reject',
              decidedAt,
              order: row,
              projectSlug: row.projectSlug,
              workSessionId: row.workSessionId,
            })
          : row.decisionAudit ?? null,
        updatedAt: decidedAt,
      };
      return orders;
    });

    return this.normalize(updatedList.find((item) => item.id === id)!);
  }

  /**
   * `known`: ordem recém-gravada pelo chamador — evita reler/parsear o orders.json
   * inteiro (MBs) só para achar a mesma solicitação.
   */
  private async beginExecution(
    orderId: string,
    known?: Order,
  ): Promise<Order> {
    let current: Order | undefined = known;
    if (!current) {
      const orders = await this.store.readAll();
      current = orders.find((item) => item.id === orderId);
    }
    if (!current) {
      throw new NotFoundException('Solicitação não encontrada');
    }

    let normalized = this.normalize(current);

    if (!normalized.projectSlug) {
      const classified = classifyOrderFailure({ kind: 'no_project' });
      return this.patchOrder(orderId, {
        status: 'failed',
        executionState: 'finished',
        message: 'Solicitação sem projeto — não é possível executar no Cursor.',
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
      });
    }

    const project = await this.projectsService.getBySlug(normalized.projectSlug);
    if (!project?.localPath) {
      return this.patchOrder(orderId, {
        status: 'accepted_stub',
        executionState: 'processing',
        message:
          'Solicitação aceita, mas o projeto não tem caminho local. Edite o projeto na mesa (chip Projetos) e informe localPath.',
        queuedAt: null,
      });
    }

    // A sessão define a pasta (projeto ou cópia isolada) e, com ela, a fila.
    const workSessionId =
      normalized.workSessionId ??
      (await this.resolveWorkSessionForProject(project.slug, null));
    const worktreePath =
      (await this.sessionWorktree(workSessionId))?.cwd ?? null;
    if (
      workSessionId !== normalized.workSessionId ||
      worktreePath !== normalized.worktreePath
    ) {
      normalized = await this.patchOrder(orderId, {
        workSessionId,
        worktreePath,
        gitBranch: await this.resolveGitBranch(project.slug, worktreePath),
      });
    }

    // Login de CLI não toca no projeto: roda na hora e não segura a fila.
    const laneKey = resolveCliLoginFromUtterance(normalized.utterance, null)
      ? null
      : projectLaneKey(worktreePath ?? project.localPath);
    if (!laneKey) return this.startExecution(normalized, project, null);

    if (this.lanes.isHeldBy(laneKey, orderId)) return normalized;
    const acquired = this.lanes.acquire(
      laneKey,
      { orderId, title: orderTitle(normalized) },
      {
        handoffFrom: normalized.quotaFailover
          ? normalized.retriedFromOrderId
          : null,
      },
    );
    if (!acquired) return this.enqueueOrder(normalized, laneKey);

    let started = false;
    try {
      // Failover continua a mesma execução; os demais respeitam quem chegou antes.
      if (
        !normalized.quotaFailover &&
        (await this.mustWaitInLane(normalized, laneKey))
      ) {
        return await this.enqueueOrder(normalized, laneKey);
      }
      const result = await this.startExecution(normalized, project, laneKey);
      started = result.status === 'running';
      return result;
    } finally {
      // Começou: quem solta a pista é o fim real da execução (startExecution).
      if (!started) this.lanes.release(laneKey, orderId);
    }
  }

  /** Há solicitação mais antiga na fila ou um diff esperando decisão? */
  private async mustWaitInLane(order: Order, laneKey: string): Promise<boolean> {
    const orders = await this.laneOrders(laneKey);
    if (pendingDiffDecision(orders)) return true;
    const queue = sortQueue(orders);
    const position = queue.findIndex((item) => item.id === order.id);
    return position < 0 ? queue.length > 0 : position > 0;
  }

  private async enqueueOrder(order: Order, laneKey: string): Promise<Order> {
    const { order: queued } = await this.patchOrderIf(
      order.id,
      (current) => current.status === 'accepted_stub',
      {
        executionState: 'processing',
        queuedAt: order.queuedAt ?? new Date().toISOString(),
        message:
          'Na fila — começa sozinha quando o projeto ficar livre.',
      },
    );
    // A pista pode ter ficado livre enquanto gravava: sem isto ninguém a puxaria.
    void this.drainLane(laneKey);
    return queued;
  }

  /** Solicitações por pasta em que rodam: a do projeto ou uma cópia isolada. */
  private async ordersByLane(): Promise<Map<string, Order[]>> {
    const [projects, orders] = await Promise.all([
      this.projectsService.list(),
      this.store.readAll(),
    ]);
    const projectKeys = new Map(
      projects.map((project) => [
        project.slug,
        projectLaneKey(project.localPath),
      ]),
    );
    const lanes = new Map<string, Order[]>();
    for (const order of orders) {
      const projectKey = projectKeys.get(order.projectSlug ?? '');
      if (!projectKey) continue;
      const key = projectLaneKey(order.worktreePath) ?? projectKey;
      const lane = lanes.get(key);
      if (lane) lane.push(order);
      else lanes.set(key, [order]);
    }
    return lanes;
  }

  /** Solicitações de todos os projetos que usam a mesma pasta. */
  private async laneOrders(laneKey: string | null): Promise<Order[]> {
    if (!laneKey) return [];
    const orders = (await this.ordersByLane()).get(laneKey) ?? [];
    return orders.map((order) => this.normalize(order));
  }

  private async orderLaneKey(order: Order): Promise<string | null> {
    if (order.worktreePath) return projectLaneKey(order.worktreePath);
    if (!order.projectSlug) return null;
    const project = await this.projectsService.getBySlug(order.projectSlug);
    return projectLaneKey(project?.localPath);
  }

  /** Cópia isolada da sessão; null = a sessão usa a pasta do projeto. */
  private async sessionWorktree(
    workSessionId: string | null,
  ): Promise<SessionWorktree | null> {
    if (!workSessionId) return null;
    const session = await this.workSessionsService.getById(workSessionId);
    return session?.worktree ?? null;
  }

  private async contiguousChainOf(order: Order): Promise<Order[]> {
    const orders = await this.laneOrders(await this.orderLaneKey(order));
    return contiguousChain(orders, order);
  }

  /** Inicia a próxima da fila, se a pasta estiver livre. */
  private async drainLane(laneKey: string): Promise<void> {
    try {
      for (;;) {
        if (this.lanes.holder(laneKey)) return;
        const orders = await this.laneOrders(laneKey);
        const next = sortQueue(orders)[0];
        if (!next || pendingDiffDecision(orders)) return;
        try {
          const result = await this.beginExecution(next.id);
          // Rodando, ou ainda na fila porque outro pegou a pista primeiro.
          if (result.status === 'running' || isQueuedOrder(result)) return;
        } catch (error) {
          this.logger.warn(
            `Falha ao iniciar solicitação da fila ${next.id}`,
            error as Error,
          );
          const classified = classifyOrderFailure({ kind: 'prepare' });
          const { applied } = await this.patchOrderIf(next.id, isQueuedOrder, {
            status: 'failed',
            executionState: 'finished',
            message: 'Não foi possível iniciar esta solicitação da fila.',
            agentSummary:
              error instanceof Error ? error.message : String(error),
            errorClass: classified.errorClass,
            errorNextStep: classified.errorNextStep,
          });
          // Não saiu da fila: parar aqui evita tentar a mesma para sempre.
          if (!applied) return;
        }
      }
    } catch (error) {
      this.logger.error(`Falha ao avançar a fila (${laneKey})`, error as Error);
    }
  }

  private async drainOrderLane(order: Order): Promise<void> {
    const key = await this.orderLaneKey(order).catch(() => null);
    if (key) await this.drainLane(key);
  }

  private async drainAllLanes(): Promise<void> {
    for (const [key, orders] of await this.ordersByLane()) {
      if (orders.some(isQueuedOrder)) await this.drainLane(key);
    }
  }

  /**
   * Quem está usando a pasta da sessão e quem espera a vez, mais o que roda em
   * paralelo nas outras pastas do projeto. Sem sessão, vale a pasta do projeto.
   */
  async projectActivity(
    projectSlug: string,
    workSessionId: string | null = null,
  ): Promise<ProjectActivity> {
    const project = projectSlug
      ? await this.projectsService.getBySlug(projectSlug)
      : null;
    if (!project?.localPath) return { current: null, queue: [], parallel: [] };
    // Sessão recém-removida: mostra a pasta do projeto até a mesa se atualizar.
    const worktree = await this.sessionWorktree(workSessionId).catch(
      () => null,
    );
    const laneKey = projectLaneKey(worktree?.cwd ?? project.localPath)!;

    const lanes = await this.ordersByLane();
    const parallel: ProjectActivity['parallel'] = [];
    for (const [key, orders] of lanes) {
      if (key === laneKey) continue;
      if (!orders.some((order) => order.projectSlug === projectSlug)) continue;
      const other = this.laneActivity(key, orders);
      if (other.current) parallel.push(other.current);
      for (const item of other.queue) parallel.push({ ...item, kind: 'queued' });
    }
    return {
      ...this.laneActivity(laneKey, lanes.get(laneKey) ?? []),
      parallel,
    };
  }

  private laneActivity(
    laneKey: string,
    raw: Order[],
  ): Pick<ProjectActivity, 'current' | 'queue'> {
    const orders = raw.map((order) => this.normalize(order));
    const toItem = (order: Order): ProjectActivityItem => ({
      orderId: order.id,
      title: orderTitle(order),
      projectSlug: order.projectSlug,
      workSessionId: order.workSessionId,
    });
    const holder = this.lanes.holder(laneKey);
    const running =
      holder?.kind === 'order'
        ? orders.find((order) => order.id === holder.orderId)
        : undefined;
    const decision = running ? null : pendingDiffDecision(orders);
    return {
      current: running
        ? { ...toItem(running), kind: 'running' }
        : decision
          ? { ...toItem(decision), kind: 'decision' }
          : null,
      queue: sortQueue(orders)
        .filter((order) => order.id !== running?.id)
        .map(toItem),
    };
  }

  /**
   * Prepara e dispara o agente. Com `laneKey`, a pista é solta só quando a
   * execução inteira termina (processo encerrado e resultado gravado).
   */
  private async startExecution(
    normalized: Order,
    project: Project,
    laneKey: string | null,
  ): Promise<Order> {
    const orderId = normalized.id;
    let workSessionId = normalized.workSessionId;
    if (!workSessionId) {
      workSessionId = await this.resolveWorkSessionForProject(
        project.slug,
        null,
      );
    }

    const workSession = await this.workSessionsService.getById(workSessionId);
    const deskProvider = await this.sessionService.getAgentProvider();
    const sessionProvider = deskProvider ?? workSession.agentProvider ?? null;
    const routing = await this.resolveRouting(normalized, {
      projectProvider: project.agentProvider ?? null,
      sessionProvider,
    });

    if (routing.reason === 'none_ready') {
      const classified = classifyOrderFailure({ kind: 'cli_unready' });
      return this.patchOrder(orderId, {
        status: 'failed',
        executionState: 'finished',
        routing,
        agentProvider: null,
        message:
          routing.notice ??
          'Nenhum agente pronto para esta solicitação. Configure um executor na mesa.',
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
      });
    }

    const backend = getAgentBackend(
      routing.provider ??
        sessionProvider ??
        project.agentProvider ??
        'cursor',
    );

    let executionCwd: string;
    try {
      executionCwd = workSession.worktree
        ? await this.worktrees.ensure(workSession.worktree)
        : await this.projectsService.resolveExecutionPath(project);
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Pasta local inválida';
      const classified = classifyOrderFailure({ kind: 'cli_unready' });
      return this.patchOrder(orderId, {
        status: 'failed',
        executionState: 'finished',
        message: detail,
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
      });
    }

    // Marca running imediatamente para a UI não esperar git/probe de CLIs.
    const startedAt = new Date().toISOString();
    const { order: preparing, applied } = await this.patchOrderIf(
      orderId,
      // Removida da fila nesse meio-tempo: não roda.
      (current) => current.status === 'accepted_stub',
      {
        status: 'running',
        executionState: 'running',
        message: routing.notice
          ? `Preparando execução… (${routing.notice})`
          : 'Preparando execução…',
        agentProvider: backend.id,
        routing,
        workSessionId,
        // A branch pode ter mudado enquanto esperava na fila.
        gitBranch: normalized.queuedAt
          ? await this.resolveGitBranch(project.slug, normalized.worktreePath)
          : (normalized.gitBranch ?? null),
        changesResultTree: null,
        executionStartedAt: startedAt,
        agentProgress: {
          phase: 'Preparando…',
          detail: null,
          toolName: null,
          lastEventAt: startedAt,
          eventCount: 0,
        },
        agentUsage: null,
      },
    );
    if (!applied) return preparing;

    void this.prepareAndExecute(orderId, {
      utterance: normalized.utterance,
      intent: normalized.intent,
      projectName: project.name,
      projectSlug: project.slug,
      localPath: executionCwd,
      workSessionId,
      providerSessionId: workSession.providerSessionId,
      backendId: backend.id,
      backendLabel: backend.label,
      attachments: normalized.attachments,
    }).catch(async (error) => {
      this.logger.error(
        `prepareAndExecute falhou (${orderId}): ${error?.stack || error}`,
      );
      const classified = classifyOrderFailure({ kind: 'prepare' });
      await this.patchOrder(orderId, {
        status: 'failed',
        executionState: 'finished',
        message: 'Falha ao preparar a execução.',
        agentSummary: String(error?.message || error),
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
      }).catch(() => undefined);
    }).finally(() => {
      if (laneKey) this.lanes.release(laneKey, orderId);
    });

    return preparing;
  }

  private async prepareAndExecute(
    orderId: string,
    input: {
      utterance: string;
      intent: string | null;
      projectName: string;
      projectSlug: string;
      localPath: string;
      workSessionId: string;
      providerSessionId: string | null;
      backendId: AgentBackendId;
      backendLabel: string;
      attachments: Order['attachments'];
    },
  ): Promise<void> {
    const current = this.normalize(await this.getById(orderId));
    if (current.status !== 'running') return;

    const loginRequest = resolveCliLoginFromUtterance(
      input.utterance,
      input.backendId,
    );

    const [{ backends: backendStatuses }, rawModelSelection] =
      await Promise.all([
        listAgentBackendStatuses(),
        this.sessionService.getModelSelection(),
      ]);
    // Prefer modelo já gravado na solicitação (ex.: herança de próximo passo);
    // sanitiza contra o catálogo para não mandar --effort em modelo que não aceita.
    const preferredModel =
      current.modelSelection?.id ? current.modelSelection : rawModelSelection;
    const { models: providerModels } = await listProviderModels(
      input.backendId,
    );
    // Modo Inteligente: o texto da solicitação decide modelo + esforço.
    // Failover de modelo grava o modelo na própria solicitação: respeita.
    let modelRouting: ModelRoutingDecision | null = null;
    const modelPinnedByFailover =
      Boolean(current.quotaFailover) && Boolean(current.modelSelection?.id);
    if (
      current.routingMode === 'smart' &&
      !modelPinnedByFailover
    ) {
      const { preference } = await this.sessionService.getRouting();
      // Cota third-party ativa no Antigravity: só considera modelos Gemini.
      const thirdPartyBlocked =
        input.backendId === 'antigravity' &&
        this.isAntigravityThirdPartyBlocked();
      modelRouting = routeModel({
        utterance: input.utterance,
        intent: input.intent,
        preference,
        provider: input.backendId,
        models: thirdPartyBlocked
          ? providerModels.filter((model) => isGeminiModelSelection(model.id))
          : providerModels,
        attachmentCount: input.attachments?.length ?? 0,
        retryAfterFailure:
          Boolean(current.retriedFromOrderId) && !current.quotaFailover,
      });
    }
    const routedSelection = modelRouting?.model
      ? sanitizePreferredSelection(modelRouting.model, providerModels)
      : null;
    const modelSelection =
      routedSelection ??
      sanitizePreferredSelection(preferredModel, providerModels) ??
      sanitizePreferredSelection(rawModelSelection, providerModels) ??
      (input.backendId === 'antigravity'
        ? {
            id: ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
            params: [...ANTIGRAVITY_GEMINI_FAILOVER_MODEL.params],
          }
        : null);

    const status = backendStatuses.find((item) => item.id === input.backendId);
    const loginTargetStatus = loginRequest
      ? backendStatuses.find((item) => item.id === loginRequest.target)
      : null;
    const allowLoginWhileUnready =
      Boolean(loginRequest) && Boolean(loginTargetStatus?.installed);
    if (
      status &&
      !status.ready &&
      !allowLoginWhileUnready
    ) {
      const steps = status.installSteps
        .map((step, i) => `${i + 1}. ${step}`)
        .join('\n');
      const classified = classifyOrderFailure({ kind: 'cli_unready' });
      await this.patchOrder(orderId, {
        status: 'failed',
        executionState: 'finished',
        agentProvider: input.backendId,
        message: `${input.backendLabel} não está pronto neste ambiente.`,
        agentSummary: [
          status.detail || `${input.backendLabel} indisponível.`,
          '',
          'Como instalar / configurar:',
          steps,
          '',
          `Docs: ${status.docsUrl}`,
          `Verificar: ${status.verifyCommand}`,
        ].join('\n'),
        errorClass: classified.errorClass,
        errorNextStep: classified.errorNextStep,
      });
      return;
    }

    const resumeAgentId = await this.resolveResumeAgentId(
      input.workSessionId,
      input.providerSessionId,
    );
    if (input.providerSessionId && !resumeAgentId) {
      await this.workSessionsService.setProviderSession(
        input.workSessionId,
        null,
      );
    }

    const inherited = await this.resolveRetryChainSnapshots(orderId);
    const sessionContextSummary = resumeAgentId
      ? null
      : await this.workSessionsService
          .getById(input.workSessionId)
          .then((ws) => ws.contextSummary)
          .catch(() => null);

    // CLIs nativos (Claude/Codex/agy/Cursor agent) já leem AGENTS.md/skills/MCP.
    const nativeCli = trustsNativeProjectContext(input.backendId);
    const [projectPolicy, onDemand, freshUndo, freshTree, failoverPriors] =
      await Promise.all([
        nativeCli
          ? Promise.resolve(null)
          : loadProjectPolicy(input.localPath),
        nativeCli
          ? Promise.resolve({ skillsBlock: null, mcpsBlock: null })
          : resolveOnDemandTooling(
              input.localPath,
              input.utterance,
              sessionContextSummary,
            ),
        inherited?.undoBaseline
          ? Promise.resolve(inherited.undoBaseline)
          : captureUndoBaseline(input.localPath),
        // Failover/retry: herda o snapshot inicial da cadeia para o painel
        // ARQUIVOS continuar mostrando o worktree acumulado (não “zerar”).
        inherited?.changesBaseTree
          ? Promise.resolve(inherited.changesBaseTree)
          : captureWorktreeTree(input.localPath).catch(() => null),
        this.failoverPriorSummaries(orderId, input.localPath),
      ]);
    const undoBaseline = freshUndo;
    const changesBaseTree = freshTree;
    const priorSummaries = failoverPriors;
    const skillsBlock = onDemand.skillsBlock;
    const mcpsBlock = onDemand.mcpsBlock;

    const still = this.normalize(await this.getById(orderId));
    if (still.status !== 'running') return;

    const continuing = Boolean(resumeAgentId);
    const fromFailover = failoverPriors.length > 0;
    const now = new Date().toISOString();
    await this.patchOrder(orderId, {
      message: fromFailover
        ? `Retomando no ${input.backendLabel} com contexto do agente anterior…`
        : continuing
          ? `Continuando no ${input.backendLabel} (mesma sessão)…`
          : `Executando no ${input.backendLabel}…`,
      agentProvider: input.backendId,
      modelSelection: modelSelection ?? null,
      modelRouting,
      agentId: resumeAgentId,
      undoBaseline,
      changesBaseTree,
      agentProgress: {
        phase: fromFailover
          ? `Failover → ${input.backendLabel} (com contexto parcial)…`
          : continuing
            ? `Retomando sessão ${input.backendLabel}…`
            : `Iniciando agente ${input.backendLabel}…`,
        detail: null,
        toolName: null,
        lastEventAt: now,
        eventCount: still.agentProgress?.eventCount ?? 0,
      },
    });

    const latest = this.normalize(await this.getById(orderId));
    // Aguarda até o fim: a pista do projeto só é solta depois disso.
    await this.executeInBackground(orderId, {
      utterance: input.utterance,
      intent: input.intent,
      projectName: input.projectName,
      projectSlug: input.projectSlug,
      localPath: input.localPath,
      agentId: resumeAgentId,
      workSessionId: input.workSessionId,
      sessionContextSummary,
      projectPolicy,
      skillsBlock,
      mcpsBlock,
      priorSummaries,
      modelSelection,
      agentProvider: input.backendId,
      attachments: input.attachments,
      commitMessage: latest.commitMessage,
    });
  }

  /**
   * Snapshot inicial da cadeia de retry/failover (raiz mais antiga com base).
   * Assim o painel ARQUIVOS e o undo cobrem o worktree acumulado.
   */
  private async resolveRetryChainSnapshots(orderId: string): Promise<{
    changesBaseTree: string | null;
    undoBaseline: string | null;
  } | null> {
    const current = this.normalize(await this.getById(orderId));
    if (!current.retriedFromOrderId) return null;

    const [, ...ancestors] = await this.contiguousChainOf(current);
    const changesBaseTree =
      ancestors.findLast((item) => item.changesBaseTree)?.changesBaseTree ??
      null;
    const undoBaseline =
      ancestors.findLast((item) => item.undoBaseline)?.undoBaseline ?? null;
    if (!changesBaseTree && !undoBaseline) return null;
    return { changesBaseTree, undoBaseline };
  }

  private async summarizeWorktreeFiles(
    localPath: string,
    fromTree: string | null | undefined,
  ): Promise<string[]> {
    if (!fromTree) return [];
    try {
      const now = await captureWorktreeTree(localPath);
      if (!now || now === fromTree) return [];
      const files = await listChangedFilesBetween(localPath, fromTree, now);
      return files.slice(0, MAX_CHANGED_FILES).map((file) => {
        const stats =
          file.additions != null || file.deletions != null
            ? ` (+${file.additions ?? 0}/-${file.deletions ?? 0})`
            : '';
        return `${file.status}: ${file.path}${stats}`;
      });
    } catch {
      return [];
    }
  }

  /** Contexto de solicitações pais (cota/failover) para o próximo agente. */
  private async failoverPriorSummaries(
    orderId: string,
    localPath: string,
  ): Promise<string[]> {
    const current = this.normalize(await this.getById(orderId));
    if (!current.retriedFromOrderId) return [];

    const parents: Order[] = [];
    let id: string | null = current.retriedFromOrderId;
    let guard = 0;
    while (id && guard < MAX_QUOTA_FAILOVERS + 1) {
      guard += 1;
      const parent: Order | null = await this.getById(id).catch(() => null);
      if (!parent) break;
      parents.push(this.normalize(parent));
      id = parent.retriedFromOrderId;
    }
    if (parents.length === 0) return [];

    // Snapshot da raiz da cadeia (mais antigo com base).
    const [, ...ancestors] = await this.contiguousChainOf(current);
    const chainBaseTree =
      ancestors.findLast((item) => item.changesBaseTree)?.changesBaseTree ??
      null;
    const worktreeFiles = await this.summarizeWorktreeFiles(
      localPath,
      chainBaseTree,
    );

    // Blocos do mais antigo → mais recente; lista de arquivos só uma vez.
    const blocks: string[] = [];
    for (let i = parents.length - 1; i >= 0; i -= 1) {
      const parent = parents[i]!;
      const parentProvider =
        parent.agentProvider === 'local'
          ? ('local' as const)
          : asAgentBackendId(parent.agentProvider);
      blocks.push(
        formatQuotaFailoverContext({
          orderId: parent.id,
          provider: parentProvider,
          utterance: parent.utterance,
          intent: parent.intent,
          agentSummary: parent.agentSummary,
          agentProgressPhase: parent.agentProgress?.phase ?? null,
          agentProgressDetail: parent.agentProgress?.detail ?? null,
          worktreeFiles: i === 0 ? worktreeFiles : [],
        }),
      );
    }
    return blocks;
  }

  /**
   * Resume nativo inchava o contexto e travava em edit (Cursor).
   * Continuidade: contextSummary da work session + política do repo.
   */
  private async resolveResumeAgentId(
    _workSessionId: string,
    _providerSessionId: string | null,
  ): Promise<string | null> {
    return null;
  }

  private async reportProgress(
    orderId: string,
    progress: Order['agentProgress'],
  ): Promise<void> {
    if (!progress) return;
    this.pendingProgress.set(orderId, progress);
    if (this.progressFlushTimers.has(orderId)) return;
    const timer = setTimeout(() => {
      this.progressFlushTimers.delete(orderId);
      void this.flushPendingProgress(orderId);
    }, PROGRESS_FLUSH_MS);
    this.progressFlushTimers.set(orderId, timer);
  }

  /** Descarta timer e grava o último progresso pendente (fim do run / cancel). */
  private async flushPendingProgress(orderId: string): Promise<void> {
    const timer = this.progressFlushTimers.get(orderId);
    if (timer) {
      clearTimeout(timer);
      this.progressFlushTimers.delete(orderId);
    }
    const progress = this.pendingProgress.get(orderId);
    this.pendingProgress.delete(orderId);
    if (!progress) return;
    try {
      await this.store.update((orders) => {
        const index = orders.findIndex((item) => item.id === orderId);
        if (index < 0) return orders;
        const current = this.normalize(orders[index]);
        if (current.status !== 'running') return orders;
        orders[index] = {
          ...current,
          agentProgress: progress,
          updatedAt: new Date().toISOString(),
        };
        return orders;
      });
    } catch {
      // Progresso é best-effort; não derruba a execução.
    }
  }

  private clearProgressDebounce(orderId: string): void {
    const timer = this.progressFlushTimers.get(orderId);
    if (timer) {
      clearTimeout(timer);
      this.progressFlushTimers.delete(orderId);
    }
    this.pendingProgress.delete(orderId);
  }

  private async patchOrder(
    orderId: string,
    patch: Partial<Order>,
  ): Promise<Order> {
    return (await this.patchOrderIf(orderId, () => true, patch)).order;
  }

  /** Aplica o patch só se `condition` valer no estado gravado (checagem atômica). */
  private async patchOrderIf(
    orderId: string,
    condition: (current: Order) => boolean,
    patch: Partial<Order>,
  ): Promise<{ order: Order; applied: boolean }> {
    let applied = false;
    const updatedList = await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === orderId);
      if (index < 0) {
        throw new NotFoundException('Solicitação não encontrada');
      }
      const current = this.normalize(orders[index]);
      if (!condition(current)) return orders;
      applied = true;
      const nextPatch = { ...patch };
      if (nextPatch.executionState) {
        nextPatch.executionState = this.transitionExecutionState(
          current.executionState,
          nextPatch.executionState,
          orderId,
        );
      }
      orders[index] = {
        ...current,
        ...nextPatch,
        updatedAt: new Date().toISOString(),
      };
      // Saiu da espera (rodando, falhou, removida): não está mais na fila.
      if (orders[index].status !== 'accepted_stub') {
        orders[index].queuedAt = null;
      }
      return orders;
    });
    return {
      order: this.normalize(updatedList.find((item) => item.id === orderId)!),
      applied,
    };
  }

  /**
   * Valida e aplica transição de phase/executionState.
   * Transição inválida é logada e ainda assim aplicada (não trava a solicitação).
   */
  private transitionExecutionState(
    from: OrderExecutionState,
    to: OrderExecutionState,
    orderId: string,
  ): OrderExecutionState {
    if (from === to) return to;
    const allowed = VALID_EXECUTION_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      this.logger.warn(
        `Transição de phase inválida em ${orderId}: ${from} → ${to}`,
      );
    }
    return to;
  }

  /** Interpreta alternativa da UI: slug de projeto ou ação. */
  private async resolveSelectedAlternative(
    selected: string | null,
    current: Order,
  ): Promise<{
    projectSlug: string | null;
    intent: string | null;
    interpretedAction: string | null;
  }> {
    if (!selected) {
      return {
        projectSlug: null,
        intent: null,
        interpretedAction: null,
      };
    }

    const normalized = selected.toLowerCase();
    // Ações conhecidas têm prioridade sobre slug de projeto (ex.: "review").
    if (ACTION_ALTERNATIVE_INTENTS.has(normalized)) {
      if (normalized === 'commit e push') {
        return {
          projectSlug: null,
          intent: 'commit',
          interpretedAction: 'commit e push',
        };
      }
      return {
        projectSlug: null,
        intent: normalized,
        interpretedAction: normalized,
      };
    }

    const asProject = await this.projectsService.getBySlug(selected);
    if (asProject && asProject.slug === selected) {
      return {
        projectSlug: asProject.slug,
        intent: null,
        interpretedAction: null,
      };
    }

    // Alternativa livre: trata como ação interpretada se estava na lista.
    if (current.alternatives.includes(selected)) {
      return {
        projectSlug: null,
        intent: current.intent,
        interpretedAction: selected,
      };
    }

    return {
      projectSlug: null,
      intent: null,
      interpretedAction: null,
    };
  }

  private async executeInBackground(
    orderId: string,
    input: {
      utterance: string;
      intent: string | null;
      projectName: string;
      projectSlug: string;
      localPath: string;
      agentId: string | null;
      workSessionId: string;
      sessionContextSummary?: string | null;
      projectPolicy?: string | null;
      skillsBlock?: string | null;
      mcpsBlock?: string | null;
      priorSummaries: string[];
      modelSelection?: { id: string; params?: { id: string; value: string }[] } | null;
      agentProvider: AgentBackendId;
      attachments?: Order['attachments'];
      commitMessage?: string | null;
    },
  ): Promise<void> {
    const backend = getAgentBackend(input.agentProvider);
    const loginRequest = resolveCliLoginFromUtterance(
      input.utterance,
      input.agentProvider,
    );
    const effectiveProvider = loginRequest?.target ?? backend.id;
    try {
      const runInput = {
        utterance: input.utterance,
        intent: input.intent,
        projectName: input.projectName,
        localPath: input.localPath,
        agentId: input.agentId,
        sessionContextSummary: input.sessionContextSummary ?? null,
        projectPolicy: input.projectPolicy ?? null,
        skillsBlock: input.skillsBlock ?? null,
        mcpsBlock: input.mcpsBlock ?? null,
        priorSummaries: input.priorSummaries,
        modelSelection: input.modelSelection,
        attachments: input.attachments ?? [],
        commitMessage: input.commitMessage ?? null,
        onProgress: (progress: AgentProgress) =>
          this.reportProgress(orderId, progress),
      };
      let limitViolation = false;
      let result;
      const resultProvider = effectiveProvider;
      if (loginRequest) {
        // Login OAuth dos CLIs: processo direto (servidor :1455 vivo até o callback).
        result = await runDirectCliLogin(orderId, runInput, loginRequest);
      } else {
        const headBefore = await readHeadSha(input.localPath);
        result = await backend.run(orderId, runInput);
        if (
          detectGitLimitViolation({
            intent: input.intent,
            headBefore,
            headAfter: await readHeadSha(input.localPath),
          })
        ) {
          limitViolation = true;
        }
      }
      if (result.cancelled || result.stalled || !result.ok) {
        if (resultProvider) {
          await this.workSessionsService.setProviderSession(
            input.workSessionId,
            null,
            resultProvider,
          );
        }
      } else if (result.agentId && resultProvider) {
        await this.workSessionsService.setProviderSession(
          input.workSessionId,
          result.agentId,
          resultProvider,
        );
        await this.projectsService.setProviderSessionId(
          input.projectSlug,
          result.agentId,
        );
      }
      await this.finishExecution(orderId, {
        ...result,
        agentProvider: resultProvider,
        changesResultTree: await this.captureResultTree(input.localPath),
        limitViolation,
        localPath: input.localPath,
      });
    } catch (error) {
      this.logger.error(`Falha no runner da solicitação ${orderId}`, error as Error);
      await this.finishExecution(orderId, {
        ok: false,
        agentProvider: effectiveProvider,
        changesResultTree: await this.captureResultTree(input.localPath),
        localPath: input.localPath,
        summary:
          error instanceof Error
            ? error.message
            : `Falha inesperada ao executar no ${backend.label}`,
      });
    }
  }

  private async finishExecution(
    orderId: string,
    result: {
      ok: boolean;
      cancelled?: boolean;
      stalled?: boolean;
      summary: string;
      followUps?: { label: string; utterance: string }[];
      runId?: string;
      agentId?: string | null;
      agentProvider?: AgentBackendId | 'local' | null;
      runUsage?: Order['agentUsage'];
      changesResultTree?: string | null;
      limitViolation?: boolean;
      /** Caminho local do repo — necessário para medir o diff pós-execução. */
      localPath?: string | null;
    },
  ): Promise<void> {
    this.clearProgressDebounce(orderId);
    // A execução terminou: não deixa sub-agents órfãos e libera o contador.
    await this.subAgents.cancelAll(orderId);
    this.subAgents.forget(orderId);
    const changesResultTree = result.changesResultTree ?? null;
    const followUps = Array.isArray(result.followUps) ? result.followUps : [];
    const agentUsage = result.runUsage ?? null;
    let shouldQuotaFailover = false;
    let failoverProvider: AgentBackendId | null = null;

    // Gate de diff: impacto pelo tamanho/fluxo real, não pela frase.
    let diffGate: DiffImpactAssessment | null = null;
    if (result.ok && !result.limitViolation && result.localPath) {
      try {
        const before = this.normalize(await this.getById(orderId));
        const base = before.changesBaseTree;
        if (
          base &&
          changesResultTree &&
          before.status === 'running' &&
          !before.userAsk &&
          // Já confirmou operação (commit/push/…) — não reabre gate pelo tamanho.
          !before.highImpact &&
          result.agentProvider !== 'local'
        ) {
          const settings = await this.settingsService.get();
          if (settings.requireHighImpactConfirmation) {
            const files = await listChangedFilesBetween(
              result.localPath,
              base,
              changesResultTree,
            );
            const assessment = assessDiffImpact(files);
            if (assessment.highImpact) {
              diffGate = assessment;
            }
          }
        }
      } catch (error) {
        this.logger.warn(
          `Falha ao avaliar impacto do diff da solicitação ${orderId}`,
          error as Error,
        );
      }
    }

    await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === orderId);
      if (index < 0) return orders;

      const current = this.normalize(orders[index]);
      // Já parado via API: só completa metadados do run, sem sobrescrever status.
      if (current.status === 'cancelled') {
        orders[index] = {
          ...current,
          changesResultTree: changesResultTree ?? current.changesResultTree,
          agentSummary: result.summary || current.agentSummary,
          followUps:
            followUps.length > 0 ? followUps : current.followUps,
          agentProgress: null,
          executionState: 'finished',
          agentUsage: agentUsage ?? current.agentUsage,
          agentRunId: result.runId ?? current.agentRunId,
          agentId: result.agentId ?? current.agentId,
          updatedAt: new Date().toISOString(),
        };
        return orders;
      }

      if (current.status !== 'running') return orders;

      if (result.cancelled) {
        orders[index] = {
          ...current,
          changesResultTree: changesResultTree ?? current.changesResultTree,
          status: 'cancelled',
          executionState: 'finished',
          message: 'Execução interrompida pelo usuário.',
          agentSummary: result.summary,
          followUps: [],
          agentProgress: null,
          agentUsage,
          agentRunId: result.runId ?? null,
          agentId: result.agentId ?? current.agentId,
          updatedAt: new Date().toISOString(),
        };
        return orders;
      }

      const execLabel =
        result.agentProvider === 'local'
          ? 'agente local'
          : result.agentProvider
            ? getAgentBackend(result.agentProvider).label
            : 'agente';
      const quotaHit =
        !result.ok &&
        !result.cancelled &&
        isQuotaLimitError(null, result.summary);
      const authHit =
        !result.ok &&
        !result.cancelled &&
        isAgentAuthError(null, result.summary);
      // Modelo local nunca passa a solicitação sozinho para um agente na nuvem.
      const failoverHit =
        !result.ok &&
        !result.cancelled &&
        (result.agentProvider ?? current.agentProvider) !== 'ollama' &&
        isProviderFailoverError(null, result.summary);
      const failedMessage = result.stalled
        ? 'Agente sem resposta — interrompido automaticamente.'
        : quotaHit
          ? `Limite/cota no ${execLabel}.`
          : authHit
            ? `Auth/token inválido no ${execLabel}.`
            : `Falha ao executar no ${execLabel}.`;
      const classified = result.ok
        ? null
        : classifyOrderFailure({
            kind: result.stalled
              ? 'stalled'
              : quotaHit
                ? 'quota'
                : authHit
                  ? 'permission'
                  : 'agent',
            message: failedMessage,
            summary: result.summary,
          });
      if (failoverHit) {
        const blocked = asAgentBackendId(
          result.agentProvider ?? current.agentProvider,
        );
        if (blocked) {
          failoverProvider = blocked;
          shouldQuotaFailover = true;
        }
      }
      // Perguntas estruturadas (mesa-ask) só existem no Modo Construir
      // (solicitação ligada a um passo do plano). No Ask/Chat a resposta do
      // agente é texto normal — um "?" na prosa não deve virar formulário.
      const isBuildOrder = Boolean(current.buildStepRef);
      const userAsk =
        isBuildOrder && result.ok && !result.limitViolation
          ? parseMesaAsk(result.summary)
          : null;
      const needsUserInput = Boolean(userAsk);
      const needsDiffConfirm =
        Boolean(diffGate) && result.ok && !needsUserInput && !result.limitViolation;
      // O bloco :::mesa-ask nunca aparece cru no resumo — nem quando o JSON
      // é inválido ou a solicitação não é do Construir.
      let cleanSummary = result.summary
        ? stripMesaAskBlock(result.summary) ||
          (needsUserInput ? userAsk!.title : '')
        : result.summary;
      // Para failover: preserva o último progresso no resumo (agentProgress zera).
      if (failoverHit && current.agentProgress?.phase) {
        const progressLine = [
          current.agentProgress.phase,
          current.agentProgress.detail,
        ]
          .filter(Boolean)
          .join(' — ');
        cleanSummary = [
          cleanSummary?.trim() || '',
          `[Último progresso antes da troca: ${progressLine}]`,
        ]
          .filter(Boolean)
          .join('\n\n');
      }
      const waitingConfirm = needsUserInput || needsDiffConfirm;
      orders[index] = {
        ...current,
        changesResultTree: changesResultTree ?? current.changesResultTree,
        status: result.ok
          ? waitingConfirm
            ? 'needs_confirmation'
            : 'done'
          : 'failed',
        executionState: waitingConfirm ? 'waiting_confirmation' : 'finished',
        highImpact: needsDiffConfirm ? true : current.highImpact,
        highImpactSource: needsDiffConfirm
          ? 'diff'
          : (current.highImpactSource ?? null),
        risk: needsDiffConfirm ? 'high' : current.risk,
        reason: needsDiffConfirm
          ? `Diff de alto impacto: ${diffGate!.reasons.join('; ')}`
          : current.reason,
        interpretationErrorCode: needsDiffConfirm
          ? 'high_impact_diff_gate'
          : result.ok
            ? current.interpretationErrorCode
            : current.interpretationErrorCode,
        message: result.limitViolation
          ? LIMIT_VIOLATION_MESSAGE
          : needsUserInput
            ? userAsk!.title
            : needsDiffConfirm
              ? 'Alterações amplas — confirme para manter ou recuse para desfazer.'
              : result.ok
                ? `Solicitação executada no ${execLabel}.`
                : failoverHit
                  ? `${failedMessage} Tentando outro agente automaticamente…`
                  : failedMessage,
        confirmationPrompt: needsUserInput
          ? userAsk!.summary || userAsk!.title
          : needsDiffConfirm
            ? diffGate!.confirmationPrompt
            : current.confirmationPrompt,
        userAsk: needsUserInput ? userAsk : null,
        limitViolation: Boolean(result.limitViolation),
        agentSummary: cleanSummary,
        followUps: result.ok && !waitingConfirm ? followUps : [],
        agentProgress: null,
        agentUsage,
        agentProvider: result.agentProvider ?? current.agentProvider,
        agentRunId: result.runId ?? null,
        agentId: result.ok ? (result.agentId ?? current.agentId) : null,
        errorClass: result.ok ? null : classified!.errorClass,
        errorNextStep: result.ok ? null : classified!.errorNextStep,
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });

    const finished = this.normalize(await this.getById(orderId));
    if (
      finished.status === 'done' &&
      finished.workSessionId &&
      finished.agentSummary?.trim()
    ) {
      try {
        await this.workSessionsService.appendContextFromOrder(
          finished.workSessionId,
          finished.utterance ?? '',
          finished.agentSummary,
        );
      } catch (err) {
        this.logger.warn(
          `Falha ao atualizar contextSummary da sessão ${finished.workSessionId}`,
          err as Error,
        );
      }
    }

    if (shouldQuotaFailover && failoverProvider) {
      const summary = finished.agentSummary || '';
      // Third-party no Antigravity: primeiro tenta Gemini no mesmo agente
      // (não bloqueia o provider ainda). Decide pelo modelo que rodou.
      const usedModelId =
        finished.modelSelection?.id ??
        (await this.sessionService.getModelSelection())?.id;
      const deferProviderBlock =
        failoverProvider === 'antigravity' &&
        isAntigravityThirdPartyQuota(finished.message, summary) &&
        !isGeminiModelSelection(usedModelId);
      if (deferProviderBlock) {
        this.markAntigravityThirdPartyBlocked(summary);
      } else {
        this.markProviderQuotaBlocked(failoverProvider, summary);
      }
      // Aguarda: a substituta herda a pista antes que a fila avance.
      await this.tryQuotaFailover(orderId, failoverProvider);
    }
  }

  /**
   * Responde perguntas/definições/portão do agente e continua o mesmo passo
   * do plano (nova solicitação ligada ao buildStepRef).
   */
  async answerAsk(id: string, body: AnswerAskDto): Promise<Order> {
    const current = this.normalize(await this.getById(id));
    if (current.status !== 'needs_confirmation' || !current.userAsk) {
      throw new ConflictException(
        'Esta solicitação não está aguardando respostas estruturadas.',
      );
    }
    const answers = Array.isArray(body.answers) ? body.answers : [];
    const cleaned = answers
      .map((row) => ({
        itemId: String(row?.itemId ?? '').trim(),
        value: String(row?.value ?? '').trim(),
      }))
      .filter((row) => row.itemId && row.value);
    if (cleaned.length === 0) {
      throw new BadRequestException('Informe ao menos uma resposta.');
    }
    const missing = current.userAsk.items.filter(
      (item) => !cleaned.some((a) => a.itemId === item.id),
    );
    const invalid = current.userAsk.items.filter((item) => {
      if (item.allowCustom !== false || !item.options?.length) return false;
      const value = cleaned.find((a) => a.itemId === item.id)?.value;
      return (
        value !== undefined &&
        !item.options.some((o) => o.id === value || o.label === value)
      );
    });
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Resposta fora das opções: ${invalid.map((m) => m.prompt).join('; ')}`,
      );
    }
    if (missing.length > 0) {
      throw new BadRequestException(
        `Faltam respostas: ${missing.map((m) => m.prompt).join('; ')}`,
      );
    }

    const utterance = formatAskAnswers({
      ask: current.userAsk,
      answers: cleaned,
    });
    const buildStepRef = current.buildStepRef ?? null;

    // Reivindica a pergunta antes de criar a continuação: dois envios
    // simultâneos (duplo clique/duas abas) não podem gerar duas execuções.
    let claimed = false;
    let previous: Order | null = null;
    await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) return orders;
      const row = this.normalize(orders[index]);
      if (row.status !== 'needs_confirmation' || !row.userAsk) return orders;
      claimed = true;
      previous = orders[index];
      orders[index] = {
        ...row,
        status: 'done',
        executionState: 'finished',
        message: 'Respostas enviadas — etapa continua.',
        confirmationPrompt: null,
        userAsk: row.userAsk,
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });
    if (!claimed) {
      throw new ConflictException(
        'Esta solicitação não está aguardando respostas estruturadas.',
      );
    }

    let continuation: Order;
    try {
      continuation = await this.create(
        {
          utterance,
          source: current.source,
          projectSlug: current.projectSlug,
          workSessionId: current.workSessionId,
        },
        {
          interpretation: {
            projectSlug: current.projectSlug,
            intent: current.intent ?? 'implement',
            interpretedAction:
              current.interpretedAction ?? current.intent ?? 'implement',
            confidence: 1,
            risk: 'low',
            reason: 'Respostas do usuário à etapa (mesa-ask)',
            alternatives: [],
            highImpact: false,
            status: 'accepted_stub',
            confirmationPrompt: null,
            message: null,
            source: current.source,
            interpretationErrorCode: null,
          },
          buildStepRef,
          capability: current.routeCapability ?? undefined,
          providerPin: current.providerPin ?? null,
        },
      );
    } catch (err) {
      // Falhou criar a continuação: devolve a pergunta para o usuário tentar de novo.
      await this.store.update((orders) => {
        const index = orders.findIndex((item) => item.id === id);
        if (index >= 0 && previous) orders[index] = previous;
        return orders;
      });
      throw err;
    }

    if (buildStepRef) {
      await this.linkOrderToBuildStep(buildStepRef, continuation.id);
    }

    return continuation;
  }

  private async resolveWorkSessionForProject(
    projectSlug: string,
    workSessionId: string | null,
  ): Promise<string> {
    if (workSessionId) {
      const ws = await this.workSessionsService.getById(workSessionId);
      if (ws.projectSlug !== projectSlug) {
        throw new BadRequestException(
          'workSessionId não pertence ao projeto informado',
        );
      }
      return ws.id;
    }

    const listed = await this.workSessionsService.list(projectSlug);
    // Sem sessão escolhida, a pasta do projeto vem antes de uma cópia isolada.
    const picked = listed.findLast((item) => !item.worktree) ?? listed.at(-1);
    if (picked) return picked.id;

    const created = await this.workSessionsService.create({ projectSlug });
    return created.id;
  }

  private normalizeAgentUsage(
    raw: Order['agentUsage'] | undefined,
  ): Order['agentUsage'] {
    if (!raw) return null;
    return {
      modelId: raw.modelId ?? null,
      usage: raw.usage ?? null,
      costUsd: raw.costUsd ?? null,
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    };
  }

  private normalize(order: Order): Order {
    return {
      ...order,
      ...describeOrderEffect({
        status: order.status,
        utterance: order.utterance ?? '',
        projectSlug: order.projectSlug ?? null,
        intent: order.intent ?? null,
        interpretedAction: order.interpretedAction ?? null,
        gitBranch: order.gitBranch ?? null,
        commitMessage: order.commitMessage ?? null,
      }),
      interpretedAction: order.interpretedAction ?? order.intent ?? null,
      risk: order.risk ?? (order.highImpact ? 'high' : 'low'),
      reason: order.reason ?? null,
      alternatives: Array.isArray(order.alternatives) ? order.alternatives : [],
      highImpact: Boolean(order.highImpact),
      highImpactSource: order.highImpactSource ?? null,
      executionState:
        order.executionState ?? this.executionStateForStatus(order.status),
      errorClass: order.errorClass ?? null,
      errorNextStep: order.errorNextStep ?? null,
      interpretationErrorCode: order.interpretationErrorCode ?? null,
      retriedFromOrderId: order.retriedFromOrderId ?? null,
      quotaFailover: Boolean(order.quotaFailover),
      gitBranch: order.gitBranch ?? null,
      deferredUntil: order.deferredUntil ?? null,
      deferReason: order.deferReason ?? null,
      userAsk: order.userAsk ?? null,
      agentSummary: order.agentSummary ?? null,
      followUps: Array.isArray(order.followUps) ? order.followUps : [],
      agentProgress: order.agentProgress ?? null,
      agentUsage: this.normalizeAgentUsage(order.agentUsage),
      executionStartedAt: order.executionStartedAt ?? null,
      queuedAt: order.queuedAt ?? null,
      worktreePath: order.worktreePath ?? null,
      modelSelection: order.modelSelection ?? null,
      agentProvider: order.agentProvider ?? null,
      routing: order.routing ?? null,
      routeCapability: order.routeCapability ?? null,
      providerPin: order.providerPin ?? null,
      routingMode: order.routingMode ?? null,
      modelRouting: order.modelRouting ?? null,
      agentRunId: order.agentRunId ?? null,
      agentId: order.agentId ?? null,
      workSessionId: order.workSessionId ?? null,
      undoBaseline: order.undoBaseline ?? null,
      changesBaseTree: order.changesBaseTree ?? null,
      changesResultTree: order.changesResultTree ?? null,
      attachments: Array.isArray(order.attachments) ? order.attachments : [],
      commitMessage: order.commitMessage ?? null,
      decisionAudit: order.decisionAudit ?? null,
      buildStepRef: order.buildStepRef ?? null,
    };
  }

  /**
   * Precedência Ask: pin da solicitação > sessão > projeto > tabela.
   * Passo de Construir: só pin da solicitação vence a tabela — o plano já escolheu
   * a capability; a sessão/projeto não engessam o passo.
   */
  private listQuotaBlockedNow(): AgentBackendId[] {
    const now = Date.now();
    for (const [id, until] of this.quotaBlockedUntil) {
      if (until <= now) this.quotaBlockedUntil.delete(id);
    }
    return [...this.quotaBlockedUntil.keys()];
  }

  /** Bloqueio só dos modelos third-party (Claude etc.) do Antigravity até o reset. */
  private markAntigravityThirdPartyBlocked(detail: string): void {
    const until = estimateQuotaResetAtMs(detail);
    this.antigravityThirdPartyBlockedUntil = until;
    this.logger.warn(
      `Cota third-party no Antigravity até ${new Date(until).toISOString()} — roteando direto para Gemini.`,
    );
  }

  private isAntigravityThirdPartyBlocked(): boolean {
    return Date.now() < this.antigravityThirdPartyBlockedUntil;
  }

  private markProviderQuotaBlocked(
    provider: AgentBackendId,
    detail: string,
  ): void {
    const until = estimateQuotaResetAtMs(detail);
    this.quotaBlockedUntil.set(provider, until);
    this.logger.warn(
      `Cota/limite em ${provider} até ${new Date(until).toISOString()}`,
    );
  }

  private async resolveRouting(
    order: Order,
    pins: {
      projectProvider: AgentBackendId | null;
      sessionProvider: AgentBackendId | null;
    },
  ): Promise<RoutingDecision> {
    const capability =
      order.routeCapability ?? capabilityFromIntent(order.intent);
    const ready = await listReadyBackendIds();
    // Inteligente: só um pedido explícito na própria solicitação (“usa o Codex”)
    // trava o agente; chip da mesa e agente do projeto deixam de valer.
    const ignoreDeskPins =
      Boolean(order.buildStepRef) || order.routingMode === 'smart';
    return routeCapability({
      capability,
      ready,
      quotaBlocked: this.listQuotaBlockedNow(),
      pins: {
        order: order.providerPin ?? parseOrderProviderPin(order.utterance),
        session: ignoreDeskPins ? null : pins.sessionProvider,
        project: ignoreDeskPins ? null : pins.projectProvider,
      },
    });
  }

  /** Cadeia retriedFromOrderId → providers já tentados (inclui o atual). */
  private async collectTriedProviders(
    orderId: string,
  ): Promise<AgentBackendId[]> {
    const tried: AgentBackendId[] = [];
    let id: string | null = orderId;
    let guard = 0;
    while (id && guard < MAX_QUOTA_FAILOVERS + 4) {
      guard += 1;
      const order: Order | null = await this.getById(id).catch(() => null);
      if (!order) break;
      const normalized = this.normalize(order);
      const provider = asAgentBackendId(normalized.agentProvider);
      if (provider && !tried.includes(provider)) tried.push(provider);
      id = normalized.retriedFromOrderId;
    }
    return tried;
  }

  /**
   * Só conta hops de failover automático — “Tentar de novo” manual não
   * consome o orçamento (antes a profundidade da cadeia matava a troca).
   */
  private async countQuotaFailoverHops(orderId: string): Promise<number> {
    let hops = 0;
    let id: string | null = orderId;
    while (id && hops < MAX_QUOTA_FAILOVERS + 2) {
      const order: Order | null = await this.getById(id).catch(() => null);
      if (!order) break;
      const normalized = this.normalize(order);
      if (normalized.quotaFailover) hops += 1;
      if (!normalized.retriedFromOrderId) break;
      id = normalized.retriedFromOrderId;
    }
    return hops;
  }

  /** Algum failover da cadeia já rodou no Antigravity com Gemini? */
  private async chainTriedGemini(orderId: string): Promise<boolean> {
    let id: string | null = orderId;
    let guard = 0;
    while (id && guard < MAX_QUOTA_FAILOVERS + 2) {
      guard += 1;
      const order: Order | null = await this.getById(id).catch(() => null);
      if (!order) break;
      const normalized = this.normalize(order);
      if (
        normalized.agentProvider === 'antigravity' &&
        isGeminiModelSelection(normalized.modelSelection?.id)
      ) {
        return true;
      }
      id = normalized.retriedFromOrderId ?? null;
    }
    return false;
  }

  private pickFailoverProvider(input: {
    capability: ReturnType<typeof capabilityFromIntent>;
    ready: AgentBackendId[];
    blocked: Set<AgentBackendId>;
  }): { provider: AgentBackendId; notice: string | null } | null {
    const capability = input.capability;
    const preference = CAPABILITY_PREFERENCE[capability];
    const ready = new Set(input.ready);
    const next = preference.find(
      (id) => ready.has(id) && !input.blocked.has(id),
    );
    if (!next) return null;
    const preferred = preference[0];
    const notice =
      preferred && preferred !== next
        ? `${providerLabel(next)} assumiu: ${providerLabel(preferred)} indisponível.`
        : null;
    return { provider: next, notice };
  }

  /**
   * Limite/cota → escolhe outro agente pronto (ou Gemini no Antigravity),
   * cria solicitação filho com pin e injeta o contexto parcial do run anterior.
   */
  private async tryQuotaFailover(
    failedOrderId: string,
    failedProvider: AgentBackendId,
  ): Promise<void> {
    try {
      const failed = this.normalize(await this.getById(failedOrderId));
      const hops = await this.countQuotaFailoverHops(failedOrderId);
      if (hops >= MAX_QUOTA_FAILOVERS) {
        this.logger.warn(
          `Failover de cota esgotou a cadeia (${failedOrderId})`,
        );
        await this.patchOrder(failedOrderId, {
          errorNextStep:
            'Limite em vários agentes. Espere o reset da cota ou escolha outro executor no chip.',
        });
        return;
      }

      const existingChild = (await this.store.readAll())
        .map((order) => this.normalize(order))
        .find((order) => order.retriedFromOrderId === failedOrderId);
      if (existingChild) return;

      const summary = failed.agentSummary || '';
      const thirdPartyQuota =
        failedProvider === 'antigravity' &&
        isAntigravityThirdPartyQuota(failed.message, summary);
      // Modelo que de fato rodou na solicitação; o chip da sessão é reserva.
      const usedModelId =
        failed.modelSelection?.id ??
        (await this.sessionService.getModelSelection())?.id;
      const smartMode = failed.routingMode === 'smart';
      // Gemini só uma vez por cadeia: se já tentou (ou o Antigravity está
      // bloqueado), segue para outro provedor.
      const canSwitchToGemini =
        thirdPartyQuota &&
        !isGeminiModelSelection(usedModelId) &&
        !this.listQuotaBlockedNow().includes('antigravity') &&
        !(await this.chainTriedGemini(failedOrderId));
      const geminiSelection: ModelSelection = {
        id: ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
        params: [...ANTIGRAVITY_GEMINI_FAILOVER_MODEL.params],
      };

      let nextProvider: AgentBackendId;
      let notice: string | null;

      if (canSwitchToGemini) {
        // Modo Inteligente: o Gemini vai fixado na filha e os chips manuais
        // ficam como estão. Modo Manual: alinha os chips ao Gemini.
        if (!smartMode) {
          // Provider primeiro, depois modelo — setAgentProvider restaura
          // byProvider e apagaria o Gemini se viesse antes.
          await this.sessionService.setAgentProvider('antigravity');
          await this.sessionService.setModelSelection(geminiSelection);
        }
        nextProvider = 'antigravity';
        notice =
          'Antigravity: cota third-party — trocando para Gemini 4 Neon (High).';
        this.logger.warn(
          `Failover de modelo Antigravity → Gemini (${failedOrderId})`,
        );
      } else {
        if (failedProvider === 'antigravity') {
          // Gemini também sem cota (ou troca já tentada) — bloqueia o
          // Antigravity inteiro e passa para outro provedor (Claude, Cursor…).
          this.markProviderQuotaBlocked(failedProvider, summary);
        }

        const tried = await this.collectTriedProviders(failedOrderId);
        const blocked = new Set([
          ...tried,
          ...this.listQuotaBlockedNow(),
          failedProvider,
        ]);
        const ready = await listReadyBackendIds();
        const capability =
          failed.routeCapability ?? capabilityFromIntent(failed.intent);
        const picked = this.pickFailoverProvider({
          capability,
          ready,
          blocked,
        });

        if (!picked) {
          await this.patchOrder(failedOrderId, {
            message: `Limite/cota no ${providerLabel(failedProvider)}. Nenhum outro agente pronto para continuar.`,
            errorNextStep:
              'Configure outro agente na mesa ou espere o reset da cota; depois use “Tentar de novo”.',
          });
          return;
        }

        nextProvider = picked.provider;
        // Modo Manual: atualiza chips da mesa para o agente que vai assumir.
        // No Inteligente o pin na filha basta; o roteador escolhe o modelo.
        if (!smartMode) {
          await this.sessionService.setAgentProvider(nextProvider);
        }
        notice =
          picked.notice ??
          `${providerLabel(nextProvider)} assumiu: ${providerLabel(failedProvider)} sem cota.`;
      }

      const utterance =
        failed.utterance?.trim() ||
        'Continue a solicitação anterior a partir do working tree.';
      const stickySlug =
        failed.projectSlug ??
        (await this.sessionService.getActiveProjectSlug());

      const created = await this.create(
        {
          utterance,
          source: failed.source,
          projectSlug: stickySlug,
          workSessionId: failed.workSessionId,
          attachments: await attachmentsToCreateDto(failed.attachments),
        },
        {
          buildStepRef: failed.buildStepRef ?? null,
          capability: failed.routeCapability ?? undefined,
          providerPin: nextProvider,
          skipStageGate: true,
          retriedFromOrderId: failedOrderId,
          quotaFailover: true,
          modelSelectionPin: canSwitchToGemini ? geminiSelection : null,
          interpretation: {
            projectSlug: stickySlug,
            intent: failed.intent ?? 'implement',
            interpretedAction:
              failed.interpretedAction ?? failed.intent ?? 'implement',
            confidence: 1,
            risk: 'low',
            reason: canSwitchToGemini
              ? `Failover automático de modelo: Antigravity Claude → Gemini`
              : `Failover automático por cota: ${providerLabel(failedProvider)} → ${providerLabel(nextProvider)}`,
            alternatives: [],
            highImpact: false,
            status: 'accepted_stub',
            confirmationPrompt: null,
            message: null,
            source: failed.source,
            interpretationErrorCode: null,
          },
        },
      );

      await this.copyChangesSnapshotsToChild(failedOrderId, created.id);

      if (failed.buildStepRef) {
        await this.linkOrderToBuildStep(failed.buildStepRef, created.id);
      }

      await this.patchOrder(created.id, {
        message: `${notice} Continuando com o contexto já executado.`,
      });
      await this.patchOrder(failedOrderId, {
        message: canSwitchToGemini
          ? `Cota third-party no Antigravity. Continuando automaticamente com Gemini.`
          : `Limite/cota no ${providerLabel(failedProvider)}. Continuando automaticamente no ${providerLabel(nextProvider)}.`,
        errorNextStep: `Solicitação ${created.id.slice(0, 8)}… retomou no ${providerLabel(nextProvider)} com o contexto parcial.`,
      });
    } catch (error) {
      this.logger.error(
        `Failover de cota falhou (${failedOrderId})`,
        error as Error,
      );
    }
  }

  private buildDecisionAudit(input: {
    action: 'confirm' | 'reject';
    decidedAt: string;
    order: Order;
    projectSlug: string | null;
    workSessionId: string | null;
  }): NonNullable<Order['decisionAudit']> {
    const utterance = input.order.utterance?.trim() || null;
    return {
      action: input.action,
      actor: 'desk-user',
      decidedAt: input.decidedAt,
      projectSlug: input.projectSlug,
      workSessionId: input.workSessionId,
      risk: input.order.risk ?? (input.order.highImpact ? 'high' : 'low'),
      reason: input.order.reason ?? null,
      interpretedAction:
        input.order.interpretedAction ?? input.order.intent ?? null,
      confirmationPrompt: input.order.confirmationPrompt ?? null,
      utteranceSummary: utterance
        ? utterance.length > 180
          ? `${utterance.slice(0, 177)}...`
          : utterance
        : null,
    };
  }

  private executionStateForStatus(status: Order['status']): Order['executionState'] {
    switch (status) {
      case 'accepted_stub':
        return 'processing';
      case 'needs_confirmation':
        return 'waiting_confirmation';
      case 'running':
        return 'running';
      case 'done':
      case 'failed':
      case 'cancelled':
      case 'undone':
      case 'error':
      case 'rejected':
        return 'finished';
      default:
        return 'idle';
    }
  }

  private async resolveGitBranch(
    projectSlug: string | null | undefined,
    worktreePath?: string | null,
  ): Promise<string | null> {
    if (!projectSlug) return null;
    try {
      if (worktreePath) return await getCurrentBranch(worktreePath);
      const project = await this.projectsService.getBySlug(projectSlug);
      if (!project?.localPath) return null;
      return await getCurrentBranch(project.localPath);
    } catch {
      return null;
    }
  }

  private isStillDeferred(order: Order, nowMs: number): boolean {
    if (!order.deferredUntil) return false;
    const until = Date.parse(order.deferredUntil);
    return Number.isFinite(until) && until > nowMs;
  }

  private isInboxCandidate(order: Order, _nowMs: number): boolean {
    // needs_confirmation (incl. adiados) + falhas acionáveis.
    if (order.status === 'needs_confirmation') return true;
    if (order.status === 'failed' || order.status === 'error') return true;
    return false;
  }

  private inboxPriority(order: Order, isDeferred: boolean): number {
    if (isDeferred) return 10;
    if (order.status === 'needs_confirmation' && order.risk === 'high') {
      return 100;
    }
    if (order.status === 'needs_confirmation' && order.highImpact) return 90;
    if (order.status === 'needs_confirmation') return 80;
    if (order.status === 'failed' || order.status === 'error') {
      if (order.errorClass === 'permission') return 70;
      if (order.errorClass === 'transient') return 55;
      return 60;
    }
    return 1;
  }
}
