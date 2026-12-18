import type { AgentBackendId } from '../agent/backend.js';
import type {
  RoutingMode,
  RoutingPreference,
} from '../agent/model-routing.js';

export type ModelParam = { id: string; value: string };

export type ModelSelection = {
  id: string;
  params?: ModelParam[];
};

export type DeskSession = {
  activeProjectSlug: string | null;
  /** Aba de trabalho (sessão Cursor) ativa neste projeto. */
  activeWorkSessionId: string | null;
  /** Modelo do agente ativo na mesa. */
  modelSelection: ModelSelection | null;
  /** Último modelo escolhido por agente (para restaurar ao voltar). */
  modelSelectionByProvider: Partial<
    Record<AgentBackendId, ModelSelection>
  > | null;
  /** Provider de execução escolhido na mesa. */
  agentProvider: AgentBackendId | null;
  /** Manual = agente e modelo escolhidos na mesa; Inteligente = roteador. */
  routingMode: RoutingMode;
  /** Só vale no modo Inteligente. */
  routingPreference: RoutingPreference;
  updatedAt: string | null;
};

export type DeskSessionView = DeskSession & {
  expiresAt: string | null;
  ttlMinutes: number;
  active: boolean;
  /** Branch git do projeto ativo (localPath), se disponível. */
  activeBranch: string | null;
};
