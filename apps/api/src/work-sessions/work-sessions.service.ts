import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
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
import { foldContextSummary } from './fold-context-summary.js';

function normalizeSession(session: WorkSession): WorkSession {
  const providerSessionId =
    session.providerSessionId ?? session.cursorAgentId ?? null;
  const agentProvider =
    typeof session.agentProvider === 'string' &&
    isAgentBackendId(session.agentProvider)
      ? session.agentProvider
      : resolveAgentBackendId(null);
  const contextSummary =
    typeof session.contextSummary === 'string' &&
    session.contextSummary.trim()
      ? session.contextSummary.trim()
      : null;
  return {
    ...session,
    agentProvider,
    providerSessionId,
    cursorAgentId: providerSessionId,
    contextSummary,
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
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly sessionService: SessionService,
    @Optional()
    private readonly store: WorkSessionsStore = new WorkSessionsStore(),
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
    const inheritContext = dto.inheritContext !== false;
    let contextSummary: string | null = null;
    if (inheritContext) {
      contextSummary = await this.resolveHandoffSummary(projectSlug);
    }
    const now = new Date().toISOString();
    const session: WorkSession = {
      id: randomUUID(),
      projectSlug,
      title,
      agentProvider: resolveAgentBackendId(project.agentProvider),
      providerSessionId: null,
      cursorAgentId: null,
      contextSummary,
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

  /** Handoff textual da sessão ativa do mesmo projeto (sem copiar orders). */
  private async resolveHandoffSummary(
    projectSlug: string,
  ): Promise<string | null> {
    const desk = await this.sessionService.getView();
    const activeId = desk.activeWorkSessionId;
    if (!activeId || desk.activeProjectSlug !== projectSlug) return null;
    try {
      const active = await this.getById(activeId);
      return active.contextSummary;
    } catch {
      return null;
    }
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

    const project = await this.projectsService.getBySlug(projectSlug);
    if (!project) {
      throw new NotFoundException(`Projeto não encontrado: ${projectSlug}`);
    }

    // list+create atômicos no store — evita duplicar sob corrida (hydrate/Strict Mode).
    let picked: WorkSession | null = null;
    await this.store.update((items) => {
      const listed = items
        .filter((item) => item.projectSlug === projectSlug)
        .map(normalizeSession)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (listed.length > 0) {
        picked = listed[listed.length - 1]!;
        return items;
      }
      const now = new Date().toISOString();
      const created: WorkSession = {
        id: randomUUID(),
        projectSlug,
        title: 'Sessão 1',
        agentProvider: resolveAgentBackendId(project.agentProvider),
        providerSessionId: null,
        cursorAgentId: null,
        contextSummary: null,
        createdAt: now,
        updatedAt: now,
      };
      picked = created;
      items.push(created);
      return items;
    });

    const session = normalizeSession(picked!);
    await this.sessionService.touchProject(projectSlug, session.id);
    return session;
  }

  async activate(id: string): Promise<WorkSession> {
    const session = await this.getById(id);
    await this.sessionService.touchProject(session.projectSlug, session.id);
    return session;
  }

  /**
   * Mantém o projeto ativo e descarta o contexto do LLM:
   * zera providerSession, abre uma work session limpa e remove a anterior
   * (substitui — não acumula abas de sessão a cada limpeza).
   */
  async resetContext(): Promise<WorkSession> {
    const desk = await this.sessionService.getView();
    const slug = desk.activeProjectSlug?.trim();
    if (!slug || !desk.active) {
      throw new BadRequestException('Nenhum projeto ativo na mesa.');
    }

    const previousId = desk.activeWorkSessionId;
    let previousTitle: string | undefined;

    if (previousId) {
      try {
        const previous = await this.getById(previousId);
        previousTitle = previous.title;
        await this.setProviderSession(previousId, null);
      } catch {
        // id órfão — segue com sessão nova
      }
    }

    try {
      await this.projectsService.setProviderSessionId(slug, null);
    } catch {
      // projeto sem campo legado — ok
    }

    // Cria a limpa antes de remover a antiga (sempre ≥1 sessão no projeto).
    // inheritContext: false — limpar contexto zera o resumo (não herda handoff).
    const fresh = await this.create({
      projectSlug: slug,
      inheritContext: false,
      ...(previousTitle ? { title: previousTitle } : {}),
    });

    if (previousId && previousId !== fresh.id) {
      try {
        await this.remove(previousId);
      } catch {
        // se a remoção falhar (ex.: corrida), mantém as duas
      }
    }

    return fresh;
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

  /** Acrescenta o resumo de uma solicitação `done` ao contextSummary da sessão. */
  async appendContextFromOrder(
    id: string,
    utterance: string,
    agentSummary: string,
  ): Promise<WorkSession> {
    const updated = await this.store.update((items) => {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) throw new NotFoundException('Sessão não encontrada');
      const current = normalizeSession(items[index]);
      items[index] = {
        ...current,
        contextSummary: foldContextSummary(
          current.contextSummary,
          utterance,
          agentSummary,
        ),
        updatedAt: new Date().toISOString(),
      };
      return items;
    });
    return normalizeSession(updated.find((item) => item.id === id)!);
  }
}
