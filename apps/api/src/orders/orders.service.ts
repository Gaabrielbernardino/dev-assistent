import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  cancelCursorAgent,
  runCursorAgent,
} from '../agent/cursor-agent.runner.js';
import {
  captureUndoBaseline,
  restoreUndoBaseline,
} from '../agent/git-undo.js';
import { interpretUtterance } from '../orchestrator/orchestrator.client.js';
import { ProjectsService } from '../projects/projects.service.js';
import { SessionService } from '../session/session.service.js';
import { WorkSessionsService } from '../work-sessions/work-sessions.service.js';
import type { CreateOrderDto, ListOrdersQuery, Order } from './order.types.js';
import { OrdersStore } from './orders.store.js';

@Injectable()
export class OrdersService {
  private readonly store = new OrdersStore();
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly projectsService: ProjectsService,
    private readonly sessionService: SessionService,
    private readonly workSessionsService: WorkSessionsService,
  ) {}

  async list(query: ListOrdersQuery = {}): Promise<Order[]> {
    const projectSlug = query.projectSlug?.trim();
    const workSessionId = query.workSessionId?.trim();

    let orders = (await this.store.readAll()).map((order) =>
      this.normalize(order),
    );

    if (workSessionId) {
      orders = orders.filter((item) => item.workSessionId === workSessionId);
    } else if (projectSlug) {
      orders = orders.filter((item) => item.projectSlug === projectSlug);
    }

    return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(id: string): Promise<Order> {
    const orders = await this.store.readAll();
    const order = orders.find((item) => item.id === id);
    if (!order) {
      throw new NotFoundException('Pedido não encontrado');
    }
    return this.normalize(order);
  }

  async create(dto: CreateOrderDto): Promise<Order> {
    const utterance = dto.utterance?.trim() ?? '';
    const source = dto.source ?? 'text';
    const now = new Date().toISOString();

    if (!utterance) {
      const order = this.normalize({
        id: randomUUID(),
        utterance: '',
        source,
        projectSlug: null,
        intent: null,
        confidence: 0,
        highImpact: false,
        status: 'error',
        confirmationPrompt: null,
        message: 'Pedido vazio',
        agentSummary: null,
        followUps: [],
        agentProgress: null,
        agentUsage: null,
        executionStartedAt: null,
        agentRunId: null,
        agentId: null,
        workSessionId: null,
        undoBaseline: null,
        createdAt: now,
        updatedAt: now,
      });
      await this.store.update((orders) => {
        orders.push(order);
        return orders;
      });
      return order;
    }

    const projects = await this.projectsService.list();
    const explicitProjectSlug = dto.projectSlug?.trim() || null;
    let explicitWorkSessionId = dto.workSessionId?.trim() || null;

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

    const interpreted = await interpretUtterance({
      utterance,
      source,
      activeProjectSlug: contextProjectSlug,
      projects: projects.map((project) => ({
        slug: project.slug,
        name: project.name,
        speakableAlias: project.speakableAlias,
      })),
    });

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
      await this.sessionService.touchProject(
        interpreted.projectSlug,
        workSessionId,
      );
    }

    let order = this.normalize({
      id: randomUUID(),
      utterance,
      source: interpreted.source,
      projectSlug: interpreted.projectSlug,
      intent: interpreted.intent,
      confidence: interpreted.confidence,
      highImpact: interpreted.highImpact,
      status: interpreted.status,
      confirmationPrompt: interpreted.confirmationPrompt ?? null,
      message: interpreted.message ?? null,
      agentSummary: null,
      followUps: [],
      agentProgress: null,
      agentUsage: null,
      executionStartedAt: null,
      agentRunId: null,
      agentId: null,
      workSessionId,
      undoBaseline: null,
      createdAt: now,
      updatedAt: now,
    });

    await this.store.update((orders) => {
      orders.push(order);
      return orders;
    });

    if (order.status === 'accepted_stub') {
      order = await this.beginExecution(order.id);
    }

    return order;
  }

  async confirm(
    id: string,
    body: { projectSlug?: string | null } = {},
  ): Promise<Order> {
    const overrideSlug = body.projectSlug?.trim() || null;

    await this.store.update(async (orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException('Pedido não encontrado');
      }

      const current = this.normalize(orders[index]);
      if (current.status !== 'needs_confirmation') {
        throw new ConflictException(
          'Só é possível confirmar pedidos em needs_confirmation',
        );
      }

      let projectSlug = overrideSlug ?? current.projectSlug;
      if (!projectSlug) {
        projectSlug = await this.sessionService.getActiveProjectSlug();
      }
      if (!projectSlug) {
        throw new ConflictException(
          'Selecione um projeto antes de confirmar este pedido',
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

      orders[index] = {
        ...current,
        projectSlug,
        workSessionId,
        status: 'accepted_stub',
        confirmationPrompt: null,
        message: `Confirmado pelo usuário (${projectSlug})`,
        updatedAt: new Date().toISOString(),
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
    return this.beginExecution(id);
  }

  async cancel(id: string): Promise<Order> {
    const current = await this.getById(id);
    if (current.status !== 'running') {
      throw new ConflictException(
        'Só é possível parar pedidos em execução (running)',
      );
    }

    const cancelled = await this.patchOrder(id, {
      status: 'cancelled',
      message: 'Execução interrompida pelo usuário.',
      agentSummary: 'Parado pelo usuário.',
      agentProgress: null,
    });

    try {
      await cancelCursorAgent(id);
    } catch (error) {
      this.logger.warn(
        `Falha ao cancelar run Cursor do pedido ${id}`,
        error as Error,
      );
    }

    // Sessão Cursor inchada após cancel/travamento → próximo pedido começa limpo.
    if (cancelled.workSessionId) {
      try {
        await this.workSessionsService.setCursorAgentId(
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
        'Só é possível desfazer o pedido concluído mais recente (done)',
      );
    }
    if (!current.undoBaseline) {
      throw new ConflictException(
        'Este pedido não tem snapshot para desfazer — não é seguro restaurar o código',
      );
    }
    if (!current.projectSlug) {
      throw new ConflictException('Pedido sem projeto');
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
        'Só o pedido concluído mais recente desta sessão pode ser desfeito',
      );
    }

    const project = await this.projectsService.getBySlug(current.projectSlug);
    if (!project?.localPath) {
      throw new ConflictException(
        'Projeto sem caminho local — não é possível desfazer',
      );
    }

    const result = await restoreUndoBaseline(
      project.localPath,
      current.undoBaseline,
      { orderId: current.id },
    );
    if (!result.ok) {
      throw new ConflictException(result.summary);
    }

    const recoveryNote = result.recoveryRef
      ? `\nRecuperação disponível: ${result.recoveryRef}`
      : '';

    return this.patchOrder(id, {
      status: 'undone',
      message: 'Alterações deste pedido desfeitas no código (com snapshot de recuperação).',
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
  }

  async reject(id: string): Promise<Order> {
    const updatedList = await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException('Pedido não encontrado');
      }

      const current = this.normalize(orders[index]);
      if (current.status !== 'needs_confirmation') {
        throw new ConflictException(
          'Só é possível rejeitar pedidos em needs_confirmation',
        );
      }

      orders[index] = {
        ...current,
        status: 'rejected',
        confirmationPrompt: null,
        message: 'Rejeitado pelo usuário',
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });

    return this.normalize(updatedList.find((item) => item.id === id)!);
  }

  private async beginExecution(orderId: string): Promise<Order> {
    const orders = await this.store.readAll();
    const current = orders.find((item) => item.id === orderId);
    if (!current) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const normalized = this.normalize(current);

    if (!normalized.projectSlug) {
      return this.patchOrder(orderId, {
        status: 'failed',
        message: 'Pedido sem projeto — não é possível executar no Cursor.',
      });
    }

    const project = await this.projectsService.getBySlug(normalized.projectSlug);
    if (!project?.localPath) {
      return this.patchOrder(orderId, {
        status: 'accepted_stub',
        message:
          'Pedido aceito, mas o projeto não tem caminho local. Configure localPath em Projetos para executar no Cursor.',
      });
    }

    let workSessionId = normalized.workSessionId;
    if (!workSessionId) {
      workSessionId = await this.resolveWorkSessionForProject(
        normalized.projectSlug,
        null,
      );
      await this.patchOrder(orderId, { workSessionId });
    }

    const workSession = await this.workSessionsService.getById(workSessionId);
    const resumeAgentId = await this.resolveResumeAgentId(
      workSessionId,
      workSession.cursorAgentId,
    );
    if (workSession.cursorAgentId && !resumeAgentId) {
      await this.workSessionsService.setCursorAgentId(workSessionId, null);
    }

    const priorSummaries = resumeAgentId
      ? []
      : await this.recentSummariesForSession(workSessionId, orderId);

    const undoBaseline = await captureUndoBaseline(project.localPath);
    const continuing = Boolean(resumeAgentId);
    const startedAt = new Date().toISOString();
    const running = await this.patchOrder(orderId, {
      status: 'running',
      message: continuing
        ? 'Continuando no Cursor (mesma sessão)…'
        : 'Executando no Cursor…',
      agentId: resumeAgentId,
      workSessionId,
      undoBaseline,
      executionStartedAt: startedAt,
      agentProgress: {
        phase: continuing
          ? 'Retomando sessão Cursor…'
          : 'Iniciando agente Cursor…',
        detail: null,
        toolName: null,
        lastEventAt: startedAt,
        eventCount: 0,
      },
      agentUsage: null,
    });

    const modelSelection = await this.sessionService.getModelSelection();

    void this.executeInBackground(orderId, {
      utterance: normalized.utterance,
      intent: normalized.intent,
      projectName: project.name,
      projectSlug: project.slug,
      localPath: project.localPath,
      agentId: resumeAgentId,
      workSessionId,
      priorSummaries,
      modelSelection,
    });

    return running;
  }

  /**
   * Evita retomar agente inchado: após cancel/fail recente ou muitos runs
   * no mesmo agentId, força Agent.create (contexto limpo).
   */
  private async resolveResumeAgentId(
    workSessionId: string,
    cursorAgentId: string | null,
  ): Promise<string | null> {
    const agentId = cursorAgentId?.trim() || null;
    if (!agentId) return null;

    const related = (await this.store.readAll())
      .filter((item) => item.workSessionId === workSessionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const latest = related.find((item) => item.status !== 'running');
    if (
      latest &&
      (latest.status === 'cancelled' || latest.status === 'failed')
    ) {
      return null;
    }

    const sameAgent = related.filter((item) => item.agentId === agentId);
    if (sameAgent.length >= 4) {
      return null;
    }

    return agentId;
  }

  private async reportProgress(
    orderId: string,
    progress: Order['agentProgress'],
  ): Promise<void> {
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
          // Mantém executionStartedAt; updatedAt marca último sinal.
          updatedAt: new Date().toISOString(),
        };
        return orders;
      });
    } catch {
      // Progresso é best-effort; não derruba a execução.
    }
  }

  private async recentSummariesForSession(
    workSessionId: string,
    excludeOrderId: string,
  ): Promise<string[]> {
    const orders = await this.store.readAll();
    return orders
      .filter(
        (item) =>
          item.workSessionId === workSessionId &&
          item.id !== excludeOrderId &&
          item.status === 'done' &&
          Boolean(item.agentSummary),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 3)
      .reverse()
      .map((item) => {
        const head = item.utterance?.trim() || '(sem texto)';
        return `Pedido: ${head}\n${item.agentSummary}`;
      });
  }

  private async patchOrder(
    orderId: string,
    patch: Partial<Order>,
  ): Promise<Order> {
    const updatedList = await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === orderId);
      if (index < 0) {
        throw new NotFoundException('Pedido não encontrado');
      }
      orders[index] = {
        ...this.normalize(orders[index]),
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });
    return this.normalize(updatedList.find((item) => item.id === orderId)!);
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
      priorSummaries: string[];
      modelSelection?: { id: string; params?: { id: string; value: string }[] } | null;
    },
  ): Promise<void> {
    try {
      const result = await runCursorAgent(orderId, {
        ...input,
        onProgress: (progress) => this.reportProgress(orderId, progress),
      });
      if (result.cancelled) {
        await this.workSessionsService.setCursorAgentId(
          input.workSessionId,
          null,
        );
      } else if (result.agentId) {
        await this.workSessionsService.setCursorAgentId(
          input.workSessionId,
          result.agentId,
        );
        // Compat: espelha no projeto a última sessão usada
        await this.projectsService.setCursorAgentId(
          input.projectSlug,
          result.agentId,
        );
      }
      await this.finishExecution(orderId, result);
    } catch (error) {
      this.logger.error(`Falha no runner do pedido ${orderId}`, error as Error);
      await this.finishExecution(orderId, {
        ok: false,
        summary:
          error instanceof Error
            ? error.message
            : 'Falha inesperada ao executar no Cursor',
      });
    }
  }

  private async finishExecution(
    orderId: string,
    result: {
      ok: boolean;
      cancelled?: boolean;
      summary: string;
      followUps?: { label: string; utterance: string }[];
      runId?: string;
      agentId?: string;
      runUsage?: Order['agentUsage'];
    },
  ): Promise<void> {
    const followUps = Array.isArray(result.followUps) ? result.followUps : [];
    const agentUsage = result.runUsage ?? null;
    await this.store.update((orders) => {
      const index = orders.findIndex((item) => item.id === orderId);
      if (index < 0) return orders;

      const current = this.normalize(orders[index]);
      // Já parado via API: só completa metadados do run, sem sobrescrever status.
      if (current.status === 'cancelled') {
        orders[index] = {
          ...current,
          agentSummary: result.summary || current.agentSummary,
          followUps:
            followUps.length > 0 ? followUps : current.followUps,
          agentProgress: null,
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
          status: 'cancelled',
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

      orders[index] = {
        ...current,
        status: result.ok ? 'done' : 'failed',
        message: result.ok
          ? result.agentId && current.agentId
            ? 'Pedido executado no Cursor (continuação da sessão).'
            : 'Pedido executado no Cursor.'
          : 'Falha ao executar no Cursor.',
        agentSummary: result.summary,
        followUps: result.ok ? followUps : [],
        agentProgress: null,
        agentUsage,
        agentRunId: result.runId ?? null,
        agentId: result.agentId ?? current.agentId,
        updatedAt: new Date().toISOString(),
      };
      return orders;
    });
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
    if (listed.length > 0) {
      return listed[listed.length - 1]!.id;
    }

    const created = await this.workSessionsService.create({ projectSlug });
    return created.id;
  }

  private normalize(order: Order): Order {
    return {
      ...order,
      agentSummary: order.agentSummary ?? null,
      followUps: Array.isArray(order.followUps) ? order.followUps : [],
      agentProgress: order.agentProgress ?? null,
      agentUsage: order.agentUsage ?? null,
      executionStartedAt: order.executionStartedAt ?? null,
      agentRunId: order.agentRunId ?? null,
      agentId: order.agentId ?? null,
      workSessionId: order.workSessionId ?? null,
      undoBaseline: order.undoBaseline ?? null,
    };
  }
}
