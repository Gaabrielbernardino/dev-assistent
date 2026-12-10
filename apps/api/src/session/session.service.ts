import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  checkoutGitBranch,
  listGitBranches,
  type GitBranchList,
} from '../agent/git-branches.js';
import {
  GIT_ACTIONS,
  parseGitInput,
  runGitAction,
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
import { ProjectsService } from '../projects/projects.service.js';
import { SessionStore } from './session.store.js';
import type {
  DeskSession,
  DeskSessionView,
  ModelSelection,
} from './session.types.js';

@Injectable()
export class SessionService {
  private readonly store = new SessionStore();

  constructor(private readonly projectsService: ProjectsService) {}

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

  async touchProject(
    slug: string,
    workSessionId?: string | null,
  ): Promise<DeskSessionView> {
    const current = await this.store.read();
    const keepWorkSession =
      workSessionId !== undefined
        ? workSessionId
        : current.activeProjectSlug === slug
          ? current.activeWorkSessionId
          : null;

    const session: DeskSession = {
      activeProjectSlug: slug,
      activeWorkSessionId: keepWorkSession,
      modelSelection: current.modelSelection,
      modelSelectionByProvider: current.modelSelectionByProvider,
      agentProvider: current.agentProvider,
      updatedAt: new Date().toISOString(),
    };
    await this.store.write(session);
    return this.toView(session);
  }

  async setModelSelection(
    selection: ModelSelection | null,
  ): Promise<DeskSessionView> {
    const current = await this.store.read();
    const byProvider: Partial<Record<AgentBackendId, ModelSelection>> = {
      ...(current.modelSelectionByProvider ?? {}),
    };
    if (current.agentProvider) {
      if (selection) byProvider[current.agentProvider] = selection;
      else delete byProvider[current.agentProvider];
    }
    const session: DeskSession = {
      ...current,
      modelSelection: selection,
      modelSelectionByProvider:
        Object.keys(byProvider).length > 0 ? byProvider : null,
      updatedAt: current.updatedAt ?? new Date().toISOString(),
    };
    await this.store.write(session);
    return this.toView(session);
  }

  async setAgentProvider(
    provider: AgentBackendId | null,
  ): Promise<DeskSessionView> {
    if (provider !== null && !isAgentBackendId(provider)) {
      throw new BadRequestException('agentProvider inválido');
    }
    const current = await this.store.read();
    const byProvider: Partial<Record<AgentBackendId, ModelSelection>> = {
      ...(current.modelSelectionByProvider ?? {}),
    };
    if (current.agentProvider && current.modelSelection) {
      byProvider[current.agentProvider] = current.modelSelection;
    }
    const restored =
      provider && byProvider[provider] ? byProvider[provider]! : null;
    const session: DeskSession = {
      ...current,
      agentProvider: provider,
      modelSelection: restored,
      modelSelectionByProvider:
        Object.keys(byProvider).length > 0 ? byProvider : null,
      updatedAt: current.updatedAt ?? new Date().toISOString(),
    };
    await this.store.write(session);
    return this.toView(session);
  }

  async clear(): Promise<DeskSessionView> {
    const current = await this.store.read();
    const session: DeskSession = {
      activeProjectSlug: null,
      activeWorkSessionId: null,
      modelSelection: current.modelSelection,
      modelSelectionByProvider: current.modelSelectionByProvider,
      agentProvider: current.agentProvider,
      updatedAt: null,
    };
    await this.store.write(session);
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
    const cwd = await this.requireActiveProjectPath();
    const result = await checkoutGitBranch(cwd, name);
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
      return runGitAction(cwd, action as GitActionId);
    }

    if (typeof body.input === 'string') {
      const parsed = parseGitInput(body.input);
      if (!parsed.ok) {
        throw new BadRequestException(parsed.error);
      }
      return runGitArgv(cwd, parsed.argv);
    }

    if (Array.isArray(body.argv)) {
      const argv = body.argv.map((item) => String(item));
      return runGitArgv(cwd, argv);
    }

    throw new BadRequestException(
      'Informe action, input ou argv para executar git.',
    );
  }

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
    return project.localPath.trim();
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
    if (!session.activeProjectSlug || !session.updatedAt) {
      return {
        activeProjectSlug: null,
        activeWorkSessionId: null,
        modelSelection: session.modelSelection ?? null,
        modelSelectionByProvider: session.modelSelectionByProvider ?? null,
        agentProvider,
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
