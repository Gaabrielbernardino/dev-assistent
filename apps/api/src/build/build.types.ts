import type { RoutingDecision } from '../agent/capability-routing.js';
import type { OrderSource, OrderStatus } from '../orders/order.types.js';

export type Capability =
  | 'code'
  | 'review'
  | 'docs'
  | 'tests'
  | 'ui'
  | 'research'
  | 'git';

export type BuildGoalStatus =
  | 'awaiting_plan_confirmation'
  | 'active'
  | 'completed'
  | 'cancelled';

export type BuildStepStatus =
  | 'pending'
  | 'needs_confirmation'
  | 'running'
  | 'done'
  | 'failed'
  | 'skipped';

export type BuildMilestoneStatus = 'pending' | 'done' | 'failed';

export type BuildStep = {
  id: string;
  /** 1-based, igual ao que a UI mostra. */
  index: number;
  title: string;
  /** Instrução enviada ao agente quando o passo roda. */
  instruction: string;
  effectSummary: string;
  limitsSummary: string | null;
  capability: Capability;
  highImpact: boolean;
  recipeId?: string | null;
  /** Resultado do roteador ao iniciar o passo. */
  routing?: RoutingDecision | null;
  /** Derivado da última solicitação do passo quando há um. */
  status: BuildStepStatus;
  orderIds: string[];
  milestoneIds: string[];
};

export type BuildMilestone = {
  id: string;
  label: string;
  /** Derivado dos passos que fecham o marco. */
  status: BuildMilestoneStatus;
  /** De onde veio a conclusão; null enquanto pendente. */
  evidence: string | null;
};

export type BuildGoal = {
  id: string;
  projectSlug: string;
  workSessionId: string | null;
  utterance: string;
  source: OrderSource;
  title: string;
  status: BuildGoalStatus;
  /** Uma linha para confirmar o plano (“Plano: … Não vou …”). */
  planSummary: string;
  /** Qual planner gerou o plano (para comparar heurística × agente depois). */
  plannerId: string;
  /** Receita que gerou o plano; null = plano livre. */
  recipeId?: string | null;
  steps: BuildStep[];
  milestones: BuildMilestone[];
  planConfirmedAt: string | null;
  cancelledAt: string | null;
  /** Sugestão de etapa (Auto); só aplica após o usuário confirmar. */
  stageSuggestion?: { stageId: string; label: string; reason: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateBuildGoalDto = {
  utterance: string;
  source?: OrderSource;
  projectSlug?: string | null;
  workSessionId?: string | null;
};

export type ApplyRecipeDto = {
  source?: OrderSource;
  projectSlug?: string | null;
  workSessionId?: string | null;
  /** Frase original (“aplica a receita auth”); default = título da receita. */
  utterance?: string | null;
};

/** Mapa solicitação → status de passo; o resto da solicitação fica no OrdersService. */
export function stepStatusFromOrder(status: OrderStatus): BuildStepStatus {
  switch (status) {
    case 'needs_confirmation':
      return 'needs_confirmation';
    case 'accepted_stub':
    case 'running':
      return 'running';
    case 'done':
      return 'done';
    case 'failed':
    case 'error':
    case 'rejected':
    case 'cancelled':
    case 'undone':
      return 'failed';
  }
}
