import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ProjectsService } from '../projects/projects.service.js';
import { SessionService } from '../session/session.service.js';
import { isAgentBackendId, type AgentBackendId } from '../agent/backend.js';
import { resolveAgentBackendId } from '../agent/backends/registry.js';
import type {
  CreateWorkSessionDto,
  WorkSession,
} from './work-session.types.js';
import { WorkSessionsStore } from './work-sessions.store.js';

function normalizeSession(session: WorkSession): WorkSession {
  const providerSessionId =
    session.providerSessionId ?? session.cursorAgentId ?? null;
  const agentProvider =
    typeof session.agentProvider === 'string' &&
    isAgentBackendId(session.agentProvider)
      ? session.agentProvider
      : resolveAgentBackendId(null);
  return {
    ...session,
    agentProvider,
    providerSessionId,
    cursorAgentId: providerSessionId,
  };
}

/** Evita colisão de título após deletes (`Sessão 2` recriado como `Sessão 2`). */
export function nextDefaultSessionTitle(existing: WorkSession[]): string {
  let max = 0;
  for (const session of existing) {
    const match = /^Sessão\s+(\d+)$/i.exec(session.title.trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `Sessão ${max + 1}`;
}

@Injectable()
export class WorkSessionsService {
  private readonly store = new WorkSessionsStore();

  constructor(
    private readonly projectsService: ProjectsService,
    private readonly sessionService: SessionService,
  ) {}

  async list(projectSlug?: string): Promise<WorkSession[]> {
    const sessions = await this.store.readAll();
    return sessions
      .filter((item) =>
        projectSlug ? item.projectSlug === projectSlug : true,
      )
      .map(normalizeSession)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getById(id: string): Promise<WorkSession> {
    const sessions = await this.store.readAll();
    const found = sessions.find((item) => item.id === id);
    if (!found) throw new NotFoundException('Sessão não encontrada');
    return normalizeSession(found);
  }

  async create(dto: CreateWorkSessionDto): Promise<WorkSession> {
    const projectSlug = dto.projectSlug?.trim();
    if (!projectSlug) {
      throw new BadRequestException('projectSlug é obrigatório');
    }
    const project = await this.projectsService.getBySlug(projectSlug);
    if (!project) {
      throw new NotFoundException(`Projeto não encontrado: ${projectSlug}`);
    }

    const existing = await this.list(projectSlug);
    const title = dto.title?.trim() || nextDefaultSessionTitle(existing);
    const now = new Date().toISOString();
    const session: WorkSession = {
      id: randomUUID(),
      projectSlug,
      title,
      agentProvider: resolveAgentBackendId(project.agentProvider),
      providerSessionId: null,
      cursorAgentId: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.store.update((items) => {
      items.push(session);
      return items;
    });

    await this.sessionService.touchProject(projectSlug, session.id);
    return normalizeSession(session);
  }

  /** Garante uma sessão ativa para o projeto (cria a primeira se preciso). */
  async ensureActiveForProject(projectSlug: string): Promise<WorkSession> {
    const desk = await this.sessionService.getView();
    if (
      desk.active &&
      desk.activeProjectSlug === projectSlug &&
      desk.activeWorkSessionId
    ) {
      try {
        const current = await this.getById(desk.activeWorkSessionId);
        if (current.projectSlug === projectSlug) return current;
      } catch {
        // id inválido — cria/recupera abaixo
      }
    }

    const listed = await this.list(projectSlug);
    if (listed.length > 0) {
      const pick = listed[listed.length - 1];
      await this.sessionService.touchProject(projectSlug, pick.id);
      return pick;
    }

    return this.create({ projectSlug, title: 'Sessão 1' });
  }

  async activate(id: string): Promise<WorkSession> {
    const session = await this.getById(id);
    await this.sessionService.touchProject(session.projectSlug, session.id);
    return session;
  }

  /**
   * Mantém o projeto ativo e descarta o contexto do LLM:
   * zera providerSession no projeto/sessão atual e cria uma work session limpa.
   */
  async resetContext(): Promise<WorkSession> {
    const desk = await this.sessionService.getView();
    const slug = desk.activeProjectSlug?.trim();
    if (!slug || !desk.active) {
      throw new BadRequestException('Nenhum projeto ativo na mesa.');
    }

    if (desk.activeWorkSessionId) {
      try {
        await this.setProviderSession(desk.activeWorkSessionId, null);
      } catch {
        // id órfão — segue com sessão nova
      }
    }

    try {
      await this.projectsService.setProviderSessionId(slug, null);
    } catch {
      // projeto sem campo legado — ok
    }

    return this.create({ projectSlug: slug });
  }

  async remove(id: string): Promise<{ ok: true; activatedId: string | null }> {
    const target = await this.getById(id);
    const siblings = await this.list(target.projectSlug);
    if (siblings.length <= 1) {
      throw new ConflictException(
        'É obrigatório manter pelo menos uma sessão no projeto',
      );
    }

    const desk = await this.sessionService.getView();
    const wasActive = desk.activeWorkSessionId === id;

    await this.store.update((items) => items.filter((item) => item.id !== id));

    const remaining = await this.list(target.projectSlug);
    if (wasActive) {
      const next = remaining[remaining.length - 1];
      await this.sessionService.touchProject(target.projectSlug, next.id);
      return { ok: true, activatedId: next.id };
    }

    return { ok: true, activatedId: desk.activeWorkSessionId };
  }

  async setCursorAgentId(
    id: string,
    cursorAgentId: string | null,
  ): Promise<WorkSession> {
    return this.setProviderSession(id, cursorAgentId);
  }

  async setProviderSession(
    id: string,
    providerSessionId: string | null,
    agentProvider?: AgentBackendId,
  ): Promise<WorkSession> {
    const updated = await this.store.update((items) => {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) throw new NotFoundException('Sessão não encontrada');
      const current = normalizeSession(items[index]);
      items[index] = {
        ...current,
        agentProvider: agentProvider ?? current.agentProvider,
        providerSessionId,
        cursorAgentId: providerSessionId,
        updatedAt: new Date().toISOString(),
      };
      return items;
    });
    return normalizeSession(updated.find((item) => item.id === id)!);
  }
}
