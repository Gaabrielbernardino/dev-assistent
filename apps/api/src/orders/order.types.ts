export type OrderStatus =
  | 'accepted_stub'
  | 'needs_confirmation'
  | 'running'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'undone'
  | 'error'
  | 'rejected';

export type OrderSource = 'voice' | 'text' | 'device';

export type Order = {
  id: string;
  utterance: string;
  source: OrderSource;
  projectSlug: string | null;
  intent: string | null;
  confidence: number;
  highImpact: boolean;
  status: OrderStatus;
  confirmationPrompt: string | null;
  message: string | null;
  agentSummary: string | null;
  agentRunId: string | null;
  /** Sessão Cursor (conversa) usada neste pedido. */
  agentId: string | null;
  /** Aba de trabalho (sessão paralela) deste pedido. */
  workSessionId: string | null;
  /** Commit-ish git do working tree antes da execução (para Desfazer). */
  undoBaseline: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateOrderDto = {
  utterance: string;
  source?: OrderSource;
  workSessionId?: string | null;
};

export type ConfirmOrderDto = {
  confirmed?: boolean;
  /** Permite definir/corrigir o projeto na confirmação (ex.: sticky ausente). */
  projectSlug?: string | null;
};
