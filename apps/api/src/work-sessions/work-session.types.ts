import type { AgentBackendId } from '../agent/backend.js';

export type WorkSession = {
  id: string;
  projectSlug: string;
  title: string;
  /** Provider de execução desta aba (cursor, stub, …). */
  agentProvider: AgentBackendId;
  /** Sessão nativa do provider (quando resume existir). */
  providerSessionId: string | null;
  /**
   * @deprecated Preferir `providerSessionId`. Mantido espelhado para clientes antigos.
   */
  cursorAgentId: string | null;
  /** Trail: caminho do git worktree isolado (cwd do agente). */
  worktreePath?: string | null;
  /** Trail: branch `da/...` do worker. */
  branch?: string | null;
  /** Trail: branch base usada no `worktree add`. */
  baseBranch?: string | null;
  /** Trail: run de origem (Fatia C). */
  trailRunId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateWorkSessionDto = {
  projectSlug: string;
  title?: string;
};
