import type { AgentBackendId } from '../agent/backend.js';

export type ModelParam = { id: string; value: string };

export type ModelSelection = {
  id: string;
  params?: ModelParam[];
};

export type DeskSession = {
  activeProjectSlug: string | null;
  /** Aba de trabalho (sessão Cursor) ativa neste projeto. */
  activeWorkSessionId: string | null;
  /** Modelo Cursor escolhido na mesa (Auto ou ID fixo). */
  modelSelection: ModelSelection | null;
  /** Provider de execução escolhido na mesa. */
  agentProvider: AgentBackendId | null;
  updatedAt: string | null;
};

export type DeskSessionView = DeskSession & {
  expiresAt: string | null;
  ttlMinutes: number;
  active: boolean;
  /** Branch git do projeto ativo (localPath), se disponível. */
  activeBranch: string | null;
};
