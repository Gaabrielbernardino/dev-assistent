import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  checkoutGitBranch,
  listGitBranches,
  type GitBranchList,
} from '../agent/git-branches.js';
import {
  abortConflicts,
  continueAfterConflicts,
  getConflictStatus,
  readConflictFile,
  resolveConflictFile,
  type ConflictBlockChoice,
  type ConflictFileView,
  type ConflictStatus,
} from '../agent/git-conflicts.js';
import {
  GIT_ACTIONS,
  actionToArgv,
  isReadOnlyGitArgv,
  parseGitInput,
  runGitArgv,
  type GitActionId,
  type GitRunResult,
} from '../agent/git-runner.js';
import {
  listProjectTooling,
  type ProjectTooling,
} from '../agent/project-tooling.js';
import { isAgentBackendId, type AgentBackendId } from '../agent/backend.js';
import { getCurrentBranch } from '../agent/git-undo.js';
import {
  DEFAULT_ROUTING_MODE,
  DEFAULT_ROUTING_PREFERENCE,
  isRoutingMode,
  isRoutingPreference,
  type RoutingMode,
  type RoutingPreference,
} from '../agent/model-routing.js';
import { ProjectLanes } from '../projects/project-lanes.js';
import { ProjectsService } from '../projects/projects.service.js';
import type { SessionWorktree } from '../agent/git-worktrees.js';
import { WorkSessionsStore } from '../work-sessions/work-sessions.store.js';
import { SessionStore } from './session.store.js';
import type {
  DeskSession,
  DeskSessionView,
  ModelSelection,
} from './session.types.js';

@Injectable()
export class SessionService {
  constructor(
    private readonly projectsService: ProjectsService,
    @Optional() private readonly store: SessionStore = new SessionStore(),
    @Optional() private readonly lanes: ProjectLanes = new ProjectLanes(),
    // Store direto: WorkSessionsService depende deste serviço (ciclo).
    @Optional()
    private readonly workSessions: WorkSessionsStore = new WorkSessionsStore(),
  ) {}

  ttlMinutes(): number {
    const raw = Number(process.env.ACTIVE_PROJECT_TTL_MINUTES ?? 45);
    return Number.isFinite(raw) && raw > 0 ? raw : 45;
  }

  async getView(): Promise<DeskSessionView> {
    const session = await this.store.read();
    return this.toView(session);
  }

  /**
   * Snapshot leve (sem git/branch) — evita recursão
   * getView → resolveActiveBranch → requireActiveProjectPath → getActiveProjectSlug → getView.
   */
  private async readActiveSnapshot(): Promise<{
    active: boolean;
    projectSlug: string | null;
    workSessionId: string | null;
  }> {
    const session = await this.store.read();
    if (!session.activeProjectSlug || !session.updatedAt) {
      return { active: false, projectSlug: null, workSessionId: null };
    }
    const updatedMs = Date.parse(session.updatedAt);
    const expiresMs = updatedMs + this.ttlMinutes() * 60_000;
    const active = Number.isFinite(updatedMs) && Date.now() < expiresMs;
    return {
      active,
      projectSlug: active ? session.activeProjectSlug : null,
      workSessionId: active ? (session.activeWorkSessionId ?? null) : null,
    };
  }

  /** Slug ativo se ainda dentro do TTL; senão null. */
  async getActiveProjectSlug(): Promise<string | null> {
    const snap = await this.readActiveSnapshot();
    return snap.projectSlug;
  }

  async getActiveWorkSessionId(): Promise<string | null> {
    const snap = await this.readActiveSnapshot();
    return snap.workSessionId;
  }

  async getModelSelection(): Promise<ModelSelection | null> {
    const session = await this.store.read();
    return session.modelSelection;
  }

  async getAgentProvider(): Promise<AgentBackendId | null> {
    const session = await this.store.read();
    return session.agentProvider;
  }

  async getRouting(): Promise<{
    mode: RoutingMode;
    preference: RoutingPreference;
  }> {
    const session = await this.store.read();
    return {
      mode: session.routingMode ?? DEFAULT_ROUTING_MODE,
      preference: session.routingPreference ?? DEFAULT_ROUTING_PREFERENCE,
    };
  }

  async setRouting(patch: {
    mode?: unknown;
    preference?: unknown;
  }): Promise<DeskSessionView> {
    if (patch.mode !== undefined && !isRoutingMode(patch.mode)) {
      throw new BadRequestException('mode inválido. Use manual ou smart.');
    }
    if (
      patch.preference !== undefined &&
      !isRoutingPreference(patch.preference)
    ) {
      throw new BadRequestException(
        'preference inválida. Use economy, balanced ou quality.',
      );
    }
    const mode = patch.mode as RoutingMode | undefined;
    const preference = patch.preference as RoutingPreference | undefined;
    const session = await this.store.update((current) => ({
      ...current,
      routingMode: mode ?? current.routingMode,
      routingPreference: preference ?? current.routingPreference,
      updatedAt: current.updatedAt ?? new Date().toISOString(),
    }));
    return this.toView(session);
  }

  async touchProject(
    slug: string,
    workSessionId?: string | null,
  ): Promise<DeskSessionView> {
    const session = await this.store.update((current) => {
      const keepWorkSession =
        workSessionId !== undefined
          ? workSessionId
          : current.activeProjectSlug === slug
            ? current.activeWorkSessionId
            : null;

      return {
        activeProjectSlug: slug,
        activeWorkSessionId: keepWorkSession,
        modelSelection: current.modelSelection,
        modelSelectionByProvider: current.modelSelectionByProvider,
        agentProvider: current.agentProvider,
        routingMode: current.routingMode,
        routingPreference: current.routingPreference,
        updatedAt: new Date().toISOString(),
      };
    });
    return this.toView(session);
  }

  async setModelSelection(
    selection: ModelSelection | null,
  ): Promise<DeskSessionView> {
    const session = await this.store.update((current) => {
      const byProvider: Partial<Record<AgentBackendId, ModelSelection>> = {
        ...(current.modelSelectionByProvider ?? {}),
      };
      if (current.agentProvider) {
        if (selection) byProvider[current.agentProvider] = selection;
        else delete byProvider[current.agentProvider];
      }
      return {
        ...current,
        modelSelection: selection,
        modelSelectionByProvider:
          Object.keys(byProvider).length > 0 ? byProvider : null,
        updatedAt: current.updatedAt ?? new Date().toISOString(),
      };
    });
    return this.toView(session);
  }

  async setAgentProvider(
    provider: AgentBackendId | null,
  ): Promise<DeskSessionView> {
    if (provider !== null && !isAgentBackendId(provider)) {
      throw new BadRequestException('agentProvider inválido');
    }
    const session = await this.store.update((current) => {
      // Mesmo provider: não restaura byProvider (evita clobber após setModelSelection).
      if (provider === current.agentProvider) {
        return current;
      }
      const byProvider: Partial<Record<AgentBackendId, ModelSelection>> = {
        ...(current.modelSelectionByProvider ?? {}),
      };
      if (current.agentProvider && current.modelSelection) {
        byProvider[current.agentProvider] = current.modelSelection;
      }
      const restored =
        provider && byProvider[provider] ? byProvider[provider]! : null;
      return {
        ...current,
        agentProvider: provider,
        modelSelection: restored,
        modelSelectionByProvider:
          Object.keys(byProvider).length > 0 ? byProvider : null,
        updatedAt: current.updatedAt ?? new Date().toISOString(),
      };
    });
    return this.toView(session);
  }

  async clear(): Promise<DeskSessionView> {
    const session = await this.store.update((current) => ({
      activeProjectSlug: null,
      activeWorkSessionId: null,
      modelSelection: current.modelSelection,
      modelSelectionByProvider: current.modelSelectionByProvider,
      agentProvider: current.agentProvider,
      routingMode: current.routingMode,
      routingPreference: current.routingPreference,
      updatedAt: null,
    }));
    return this.toView(session);
  }

  async listBranches(options: { fetch?: boolean } = {}): Promise<GitBranchList> {
    const cwd = await this.requireActiveProjectPath();
    return listGitBranches(cwd, options);
  }

  async checkoutBranch(branchName: string): Promise<DeskSessionView> {
    const name = branchName?.trim();
    if (!name) {
      throw new BadRequestException('branch é obrigatório');
    }
    const worktree = await this.activeWorktree();
    if (worktree) {
      throw new BadRequestException(
        `Esta sessão trabalha numa cópia isolada, na branch "${worktree.branch}". Para trocar de branch, use uma sessão comum do projeto.`,
      );
    }
    const cwd = await this.requireActiveProjectPath();
    const result = await this.lanes.runExclusive(cwd, 'trocar de branch', () =>
      checkoutGitBranch(cwd, name),
    );
    if (!result.ok) {
      if (/não commitadas/i.test(result.summary)) {
        throw new ConflictException(result.summary);
      }
      throw new BadRequestException(result.summary);
    }
    return this.getView();
  }

  async listTooling(): Promise<ProjectTooling> {
    const cwd = await this.requireActiveProjectPath();
    return listProjectTooling(cwd);
  }

  async runGit(body: {
    action?: string;
    input?: string;
    argv?: string[];
  }): Promise<GitRunResult> {
    const cwd = await this.requireActiveProjectPath();

    if (body.action?.trim()) {
      const action = body.action.trim();
      if (!(GIT_ACTIONS as readonly string[]).includes(action)) {
        throw new BadRequestException(
          `action inválida. Use: ${GIT_ACTIONS.join(', ')}`,
        );
      }
      return this.runGitGuarded(cwd, actionToArgv(action as GitActionId));
    }

    if (typeof body.input === 'string') {
      const parsed = parseGitInput(body.input);
      if (!parsed.ok) {
        throw new BadRequestException(parsed.error);
      }
      return this.runGitGuarded(cwd, parsed.argv);
    }

    if (Array.isArray(body.argv)) {
      const argv = body.argv.map((item) => String(item));
      return this.runGitGuarded(cwd, argv);
    }

    throw new BadRequestException(
      'Informe action, input ou argv para executar git.',
    );
  }

  /** Consultas passam sempre; o que altera o repositório espera o agente. */
  private runGitGuarded(cwd: string, argv: string[]): Promise<GitRunResult> {
    if (isReadOnlyGitArgv(argv)) return runGitArgv(cwd, argv);
    return this.lanes.runExclusive(cwd, `rodar “git ${argv[0]}”`, () =>
      runGitArgv(cwd, argv),
    );
  }

  async listConflicts(): Promise<ConflictStatus> {
    const cwd = await this.requireActiveProjectPath();
    return getConflictStatus(cwd);
  }

  async getConflictFile(filePath: string): Promise<ConflictFileView> {
    const cwd = await this.requireActiveProjectPath();
    try {
      return await readConflictFile(cwd, filePath);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Falha ao ler conflito',
      );
    }
  }

  async resolveConflict(body: {
    path?: string;
    choice?: 'ours' | 'theirs';
    blockChoices?: Record<string, ConflictBlockChoice>;
    content?: string;
  }): Promise<{ ok: true; path: string; status: ConflictStatus }> {
    const cwd = await this.requireActiveProjectPath();
    const filePath = String(body?.path ?? '').trim();
    if (!filePath) {
      throw new BadRequestException('Informe path do arquivo em conflito.');
    }
    const result = await this.lanes.runExclusive(
      cwd,
      'resolver conflitos',
      () =>
        resolveConflictFile(cwd, filePath, {
          choice: body.choice,
          blockChoices: body.blockChoices,
          content: body.content,
        }),
    );
    if (!result.ok) {
      throw new BadRequestException(result.error);
    }
    const status = await getConflictStatus(cwd);
    return { ok: true, path: result.path, status };
  }

  async continueConflicts(): Promise<{ ok: boolean; summary: string; status: ConflictStatus }> {
    const cwd = await this.requireActiveProjectPath();
    const result = await this.lanes.runExclusive(
      cwd,
      'concluir a resolução de conflitos',
      () => continueAfterConflicts(cwd),
    );
    const status = await getConflictStatus(cwd);
    if (!result.ok) {
      throw new ConflictException(result.summary);
    }
    return { ...result, status };
  }

  async abortConflictOp(): Promise<{ ok: boolean; summary: string; status: ConflictStatus }> {
    const cwd = await this.requireActiveProjectPath();
    const result = await this.lanes.runExclusive(
      cwd,
      'abortar a operação git',
      () => abortConflicts(cwd),
    );
    const status = await getConflictStatus(cwd);
    if (!result.ok) {
      throw new BadRequestException(result.summary);
    }
    return { ...result, status };
  }

  /** Cópia isolada da sessão ativa; null = a sessão usa a pasta do projeto. */
  private async activeWorktree(): Promise<SessionWorktree | null> {
    const { workSessionId } = await this.readActiveSnapshot();
    if (!workSessionId) return null;
    const sessions = await this.workSessions.readAll();
    return (
      sessions.find((item) => item.id === workSessionId)?.worktree ?? null
    );
  }

  /** Pasta em que a sessão ativa trabalha: a do projeto ou a cópia isolada. */
  private async requireActiveProjectPath(): Promise<string> {
    const snap = await this.readActiveSnapshot();
    const slug = snap.projectSlug;
    if (!slug) {
      throw new BadRequestException('Nenhum projeto ativo na mesa.');
    }
    const project = await this.projectsService.getBySlug(slug);
    if (!project) {
      throw new NotFoundException(`Projeto "${slug}" não encontrado.`);
    }
    if (!project.localPath?.trim()) {
      throw new BadRequestException(
        'Projeto sem caminho local. Informe localPath no chip de projetos.',
      );
    }
    return (await this.activeWorktree())?.cwd ?? project.localPath.trim();
  }

  private async resolveActiveBranch(
    projectSlug: string | null,
  ): Promise<string | null> {
    if (!projectSlug) return null;
    try {
      const cwd = await this.requireActiveProjectPath().catch(async () => {
        const project = await this.projectsService.getBySlug(projectSlug);
        return project?.localPath?.trim() || null;
      });
      if (!cwd) return null;
      return getCurrentBranch(cwd);
    } catch {
      return null;
    }
  }

  private async toView(session: DeskSession): Promise<DeskSessionView> {
    const ttlMinutes = this.ttlMinutes();
    const agentProvider = session.agentProvider ?? null;
    const routingMode = session.routingMode ?? DEFAULT_ROUTING_MODE;
    const routingPreference =
      session.routingPreference ?? DEFAULT_ROUTING_PREFERENCE;
    if (!session.activeProjectSlug || !session.updatedAt) {
      return {
        activeProjectSlug: null,
        activeWorkSessionId: null,
        modelSelection: session.modelSelection ?? null,
        modelSelectionByProvider: session.modelSelectionByProvider ?? null,
        agentProvider,
        routingMode,
        routingPreference,
        updatedAt: session.updatedAt,
        expiresAt: null,
        ttlMinutes,
        active: false,
        activeBranch: null,
      };
    }

    const updatedMs = Date.parse(session.updatedAt);
    const expiresMs = updatedMs + ttlMinutes * 60_000;
    const active = Number.isFinite(updatedMs) && Date.now() < expiresMs;
    const activeProjectSlug = active ? session.activeProjectSlug : null;
    const activeBranch = active
      ? await this.resolveActiveBranch(activeProjectSlug)
      : null;

    return {
      activeProjectSlug,
      activeWorkSessionId: active ? (session.activeWorkSessionId ?? null) : null,
      modelSelection: session.modelSelection ?? null,
      modelSelectionByProvider: session.modelSelectionByProvider ?? null,
      agentProvider,
      routingMode,
      routingPreference,
      updatedAt: session.updatedAt,
      expiresAt: Number.isFinite(expiresMs)
        ? new Date(expiresMs).toISOString()
        : null,
      ttlMinutes,
      active,
      activeBranch,
    };
  }
}
