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
  /**
   * Resumo acumulado da sessão (continuidade do harness sem Agent.resume).
   * Atualizado a cada solicitação `done`; handoff em create; null após reset.
   */
  contextSummary: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateWorkSessionDto = {
  projectSlug: string;
  title?: string;
  /**
   * Se true (default), herda `contextSummary` da sessão ativa do mesmo projeto.
   * reset-context passa false para zerar de verdade.
   */
  inheritContext?: boolean;
};
