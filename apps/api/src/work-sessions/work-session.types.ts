import type { AgentBackendId } from '../agent/backend.js';
import type { SessionWorktree } from '../agent/git-worktrees.js';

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
  /**
   * Cópia isolada do projeto: a sessão roda em paralelo com as outras.
   * null = trabalha direto na pasta do projeto (com fila).
   */
  worktree?: SessionWorktree | null;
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
  /**
   * Trabalha numa cópia isolada (git worktree). Começa sem o resumo da sessão
   * ativa, que descreve arquivos que podem não existir na cópia.
   */
  isolated?: boolean;
};
