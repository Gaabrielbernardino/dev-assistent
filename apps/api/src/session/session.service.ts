import { Injectable } from '@nestjs/common';
import { SessionStore } from './session.store.js';
import type { DeskSession, DeskSessionView } from './session.types.js';

@Injectable()
export class SessionService {
  private readonly store = new SessionStore();

  ttlMinutes(): number {
    const raw = Number(process.env.ACTIVE_PROJECT_TTL_MINUTES ?? 45);
    return Number.isFinite(raw) && raw > 0 ? raw : 45;
  }

  async getView(): Promise<DeskSessionView> {
    const session = await this.store.read();
    return this.toView(session);
  }

  /** Slug ativo se ainda dentro do TTL; senão null. */
  async getActiveProjectSlug(): Promise<string | null> {
    const view = await this.getView();
    return view.active ? view.activeProjectSlug : null;
  }

  async getActiveWorkSessionId(): Promise<string | null> {
    const view = await this.getView();
    return view.active ? view.activeWorkSessionId : null;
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
      updatedAt: new Date().toISOString(),
    };
    await this.store.write(session);
    return this.toView(session);
  }

  async clear(): Promise<DeskSessionView> {
    const session: DeskSession = {
      activeProjectSlug: null,
      activeWorkSessionId: null,
      updatedAt: null,
    };
    await this.store.write(session);
    return this.toView(session);
  }

  private toView(session: DeskSession): DeskSessionView {
    const ttlMinutes = this.ttlMinutes();
    if (!session.activeProjectSlug || !session.updatedAt) {
      return {
        activeProjectSlug: null,
        activeWorkSessionId: null,
        updatedAt: session.updatedAt,
        expiresAt: null,
        ttlMinutes,
        active: false,
      };
    }

    const updatedMs = Date.parse(session.updatedAt);
    const expiresMs = updatedMs + ttlMinutes * 60_000;
    const active = Number.isFinite(updatedMs) && Date.now() < expiresMs;

    return {
      activeProjectSlug: active ? session.activeProjectSlug : null,
      activeWorkSessionId: active ? (session.activeWorkSessionId ?? null) : null,
      updatedAt: session.updatedAt,
      expiresAt: Number.isFinite(expiresMs)
        ? new Date(expiresMs).toISOString()
        : null,
      ttlMinutes,
      active,
    };
  }
}
