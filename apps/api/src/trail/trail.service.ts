import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isAgentBackendId } from '../agent/backend.js';
import { resolveAgentBackendId } from '../agent/backends/registry.js';
import type { Order } from '../orders/order.types.js';
import { OrdersService } from '../orders/orders.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { WorkSessionsService } from '../work-sessions/work-sessions.service.js';
import { deriveTrailLane } from './trail-lane.js';
import {
  TRAIL_LANES,
  type TrailBoard,
  type TrailLane,
  type TrailWorkerCard,
} from './trail.types.js';
import { WorktreeService } from './worktree.service.js';

@Injectable()
export class TrailService {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly workSessionsService: WorkSessionsService,
    private readonly ordersService: OrdersService,
    private readonly worktreeService: WorktreeService,
  ) {}

  /**
   * Fatia A/B: board a partir das work sessions do projeto + último Order.
   * TrailRun / spawn entram na Fatia C.
   */
  async getBoard(projectSlugRaw: string): Promise<TrailBoard> {
    const projectSlug = projectSlugRaw?.trim();
    if (!projectSlug) {
      throw new BadRequestException('projectSlug é obrigatório');
    }

    const project = await this.projectsService.getBySlug(projectSlug);
    if (!project) {
      throw new NotFoundException(`Projeto não encontrado: ${projectSlug}`);
    }

    const [sessions, orders] = await Promise.all([
      this.workSessionsService.list(projectSlug),
      this.ordersService.list({ projectSlug }),
    ]);

    const latestBySession = new Map<string, Order>();
    for (const order of orders) {
      const ws = order.workSessionId?.trim();
      if (!ws) continue;
      if (!latestBySession.has(ws)) {
        latestBySession.set(ws, order);
      }
    }

    const columns = emptyColumns();
    sessions.forEach((session, index) => {
      const last = latestBySession.get(session.id) ?? null;
      const lane = deriveTrailLane(last);
      const provider = isAgentBackendId(session.agentProvider)
        ? session.agentProvider
        : resolveAgentBackendId(project.agentProvider);

      const card: TrailWorkerCard = {
        id: `trail-ws-${session.id}`,
        trailRunId: session.trailRunId ?? null,
        workSessionId: session.id,
        projectSlug,
        title: session.title,
        sortOrder: index,
        branch: session.branch ?? last?.gitBranch ?? null,
        worktreePath: session.worktreePath ?? null,
        baseBranch: session.baseBranch ?? null,
        agentProvider: provider,
        prUrl: null,
        ciStatus: null,
        reviewStatus: null,
        lane,
        lastOrderId: last?.id ?? null,
        lastOrderStatus: last?.status ?? null,
        progressPhase:
          last?.agentProgress?.phase ??
          last?.message ??
          last?.confirmationPrompt ??
          null,
        highImpact: Boolean(last?.highImpact),
        errorMessage:
          last?.status === 'error' || last?.status === 'failed'
            ? last.message
            : null,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      };
      columns[lane].push(card);
    });

    const totals = Object.fromEntries(
      TRAIL_LANES.map((lane) => [lane, columns[lane].length]),
    ) as Record<TrailLane, number>;

    return {
      projectSlug,
      run: null,
      columns,
      totals,
    };
  }

  /** Fatia B: cria (ou reusa) worktree isolado para a sessão. */
  async ensureWorktree(workSessionId: string) {
    const session = await this.workSessionsService.getById(workSessionId);
    if (session.worktreePath && session.branch) {
      return {
        session,
        created: false as const,
      };
    }

    const project = await this.projectsService.getBySlug(session.projectSlug);
    if (!project?.localPath) {
      throw new BadRequestException(
        'Projeto sem localPath — configure a pasta do repo na mesa.',
      );
    }

    const created = await this.worktreeService.createWorkerWorktree({
      projectLocalPath: project.localPath,
      titleOrSlug: session.title || session.id.slice(0, 8),
      baseBranch: session.baseBranch,
    });

    const updated = await this.workSessionsService.patch(session.id, {
      worktreePath: created.worktreePath,
      branch: created.branch,
      baseBranch: created.baseBranch,
    });

    return { session: updated, created: true as const };
  }

  /**
   * Remove worktree da sessão. Dirty sem force → needs_confirmation payload.
   */
  async removeWorktree(workSessionId: string, force = false) {
    const session = await this.workSessionsService.getById(workSessionId);
    if (!session.worktreePath) {
      return { status: 'removed' as const, session };
    }

    const project = await this.projectsService.getBySlug(session.projectSlug);
    if (!project?.localPath) {
      throw new BadRequestException('Projeto sem localPath');
    }

    const result = await this.worktreeService.removeWorkerWorktree({
      projectLocalPath: project.localPath,
      worktreePath: session.worktreePath,
      force,
    });

    if (result.status === 'dirty_needs_confirmation') {
      throw new ConflictException({
        code: 'worktree_dirty',
        message:
          'Worktree com alterações locais. Confirme a remoção forçada para descartar.',
        worktreePath: result.worktreePath,
        needs_confirmation: true,
      });
    }

    const updated = await this.workSessionsService.patch(session.id, {
      worktreePath: null,
      branch: null,
      baseBranch: null,
    });
    return { status: 'removed' as const, session: updated };
  }
}

function emptyColumns(): Record<TrailLane, TrailWorkerCard[]> {
  return {
    planned: [],
    working: [],
    needs_you: [],
    in_review: [],
    ready_to_merge: [],
    done: [],
  };
}
