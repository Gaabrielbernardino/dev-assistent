import type { AgentBackendId } from '../agent/backend.js';
import type { RoutingDecision } from '../agent/capability-routing.js';
import type {
  ModelRoutingDecision,
  RoutingMode,
} from '../agent/model-routing.js';
import type { Capability } from '../build/build.types.js';
import type { ChangedFile, FileDiff } from '../agent/git-changes.js';
import type { ModelSelection } from '../session/session.types.js';
import type { MesaAsk } from './mesa-ask.js';

export type { ModelSelection };

export type { ChangedFile, FileDiff };
export type { RoutingDecision };
export type { MesaAsk };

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

export type OrderRisk = 'low' | 'medium' | 'high';
export type OrderErrorClass =
  | 'transient'
  | 'permission'
  | 'ambiguity'
  | 'fatal';
export type OrderExecutionState =
  | 'idle'
  | 'processing'
  | 'waiting_confirmation'
  | 'retrying'
  | 'running'
  | 'finished';

export type OrderDecisionAction = 'confirm' | 'reject';

/** Trilha de decisão de confirmação (auditoria). */
export type OrderDecisionAudit = {
  action: OrderDecisionAction;
  /** Ator local da mesa (single-user por enquanto). */
  actor: string;
  decidedAt: string;
  projectSlug: string | null;
  workSessionId: string | null;
  risk: OrderRisk;
  reason: string | null;
  interpretedAction: string | null;
  confirmationPrompt: string | null;
  utteranceSummary: string | null;
};

/** Status em que dá para reenviar o mesma solicitação. */
export const RETRYABLE_ORDER_STATUSES: OrderStatus[] = [
  'failed',
  'error',
  'cancelled',
  'rejected',
];

export type OrderSource = 'voice' | 'text' | 'device';

export type OrderAgentProvider =
  | 'cursor'
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  /** Modelos locais do Ollama. */
  | 'ollama'
  /** Git/commit/push direto na mesa, sem CLI de coding agent. */
  | 'local'
  /** @deprecated removido do seletor; solicitações antigos podem ainda trazer. */
  | 'stub';

export type OrderFollowUp = {
  label: string;
  utterance: string;
  recommended?: boolean;
};

/** Arquivo anexado à solicitação (salvo em apps/data/order-attachments/). */
export type OrderAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  /** Caminho absoluto no disco da mesa. */
  path: string;
};

export type CreateOrderAttachmentDto = {
  name: string;
  mimeType?: string;
  contentBase64: string;
};

export type OrderAgentProgress = {
  phase: string;
  detail: string | null;
  toolName: string | null;
  lastEventAt: string;
  eventCount: number;
  /** Uso parcial (tasks/tokens) enquanto o run está ativo. */
  runUsage?: OrderAgentUsage | null;
  /** Texto parcial da resposta (stream) — Modo Chat. */
  assistantText?: string | null;
};

/** Uso reportado pelo agente na conclusão do run. */
export type OrderAgentUsage = {
  modelId: string | null;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
    reasoningTokens?: number;
  } | null;
  costUsd: number | null;
  tasks: Array<{
    label: string;
    status: string | null;
    modelId: string | null;
    usage: OrderAgentUsage['usage'];
    costUsd: number | null;
  }>;
};

/** Sub-agent read-only (research/review) acionado pelo agente desta solicitação. */
export type OrderSubAgentRun = {
  subOrderId: string;
  capability: string;
  provider: string | null;
  status: 'running' | 'done' | 'failed' | 'cancelled' | 'rejected';
  task: string;
  summary: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type Order = {
  id: string;
  utterance: string;
  source: OrderSource;
  projectSlug: string | null;
  intent: string | null;
  interpretedAction: string | null;
  confidence: number;
  risk: OrderRisk;
  reason: string | null;
  alternatives: string[];
  highImpact: boolean;
  /**
   * De onde veio o alto impacto:
   * - operation/utterance = gate pré-execução (frase/comando)
   * - diff = gate pós-execução (tamanho/fluxo do working tree)
   */
  highImpactSource?: 'utterance' | 'operation' | 'diff' | null;
  status: OrderStatus;
  executionState: OrderExecutionState;
  /** Classificação acionável quando status=failed|error. */
  errorClass: OrderErrorClass | null;
  /** Próximo passo sugerido para a mesa. */
  errorNextStep: string | null;
  /** Código de interpretação (orquestrador) — distinto de falha de execução. */
  interpretationErrorCode: string | null;
  /** Solicitação original quando este veio de retry idempotente. */
  retriedFromOrderId: string | null;
  /**
   * true = esta solicitação foi criado pelo failover automático de cota/auth
   * (não conta “Tentar de novo” manual na profundidade da cadeia).
   */
  quotaFailover?: boolean;
  /** Branch git no momento da solicitação (contexto de decisão). */
  gitBranch: string | null;
  /** Se adiado: volta à fila ativa quando deferredUntil <= agora. */
  deferredUntil: string | null;
  deferReason: string | null;
  confirmationPrompt: string | null;
  /**
   * Solicitação de input estruturado do agente (perguntas/definições/portão).
   * Quando presente com status=needs_confirmation, a mesa mostra o card de respostas.
   */
  userAsk?: MesaAsk | null;
  /** Tradutor de efeito: “Vou …” (derivado; ver effect-summary.ts). */
  effectSummary?: string | null;
  /** Tradutor de efeito: “Não vou …” — só limites garantidos ou instruídos ao agente. */
  limitsSummary?: string | null;
  /** O agente mudou o HEAD numa solicitação cujo limite proibia escrita em git. */
  limitViolation?: boolean;
  /** Mensagem de commit proposta/confirmada na mesa. */
  commitMessage: string | null;
  message: string | null;
  agentSummary: string | null;
  /** Próximos passos sugeridos pelo agente (botões na Ask). */
  followUps: OrderFollowUp[];
  /** Progresso live enquanto status=running (stream do Cursor). */
  agentProgress: OrderAgentProgress | null;
  /** Modelo/tokens/custo do run concluído. */
  agentUsage: OrderAgentUsage | null;
  /** Sub-agents read-only acionados durante a execução (visibilidade na mesa). */
  subAgents?: OrderSubAgentRun[];
  /**
   * Entrou na fila do projeto (outro agente está usando a pasta). Só existe com
   * status=accepted_stub; zera quando começa, falha ou é removida.
   */
  queuedAt?: string | null;
  /**
   * Cópia isolada da sessão onde esta solicitação roda; null = pasta do projeto.
   * Fica gravada aqui para desfazer/diff nunca caírem na pasta errada, mesmo
   * depois que a sessão for removida.
   */
  worktreePath?: string | null;
  /** Recusar o diff devolveu os arquivos ao estado anterior. */
  changesReverted?: boolean;
  /** Início real da execução do agente (timer estável). */
  executionStartedAt: string | null;
  /** Snapshot do modelo usado nesta solicitação (chips/Detalhes após failover). */
  modelSelection?: ModelSelection | null;
  /** Provider que executou (ou está executando) esta solicitação. */
  agentProvider: OrderAgentProvider | null;
  /** Decisão do roteador de capability. */
  routing?: RoutingDecision | null;
  /** Capability pedida (passo de plano); Ask deriva do intent se ausente. */
  routeCapability?: Capability | null;
  /** Pin de agente nesta solicitação (“usa o Codex”); vence sessão/projeto. */
  providerPin?: AgentBackendId | null;
  /** Modo da mesa quando a solicitação foi criada (null = anterior ao recurso). */
  routingMode?: RoutingMode | null;
  /** Decisão do roteador de modelo (só no modo Inteligente). */
  modelRouting?: ModelRoutingDecision | null;
  agentRunId: string | null;
  /** Sessão nativa do provider usada nesta solicitação. */
  agentId: string | null;
  /** Aba de trabalho (sessão paralela) desta solicitação. */
  workSessionId: string | null;
  /** Commit-ish git do working tree antes da execução (para Desfazer). */
  undoBaseline: string | null;
  /** Árvore git do working tree antes da execução (base do painel de arquivos). */
  changesBaseTree?: string | null;
  /** Árvore git do working tree ao fim da execução (null enquanto roda). */
  changesResultTree?: string | null;
  /** Arquivos/imagens enviados com a solicitação. */
  attachments: OrderAttachment[];
  /** Última decisão de confirmação/rejeição (se houver). */
  decisionAudit: OrderDecisionAudit | null;
  /** Passo do Modo Construir que gerou esta solicitação. */
  buildStepRef?: { goalId: string; stepId: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateOrderDto = {
  utterance: string;
  source?: OrderSource;
  /** Contexto da mesa (ex.: query da Ask); precede a sessão global na interpretação. */
  projectSlug?: string | null;
  workSessionId?: string | null;
  /**
   * Próximo passo / continuação: herda projeto, work session, provider e
   * modelSelection da solicitação pai (evita chip stale tipo modelo inválido).
   */
  inheritFromOrderId?: string | null;
  /** Anexos (base64) — imagens, docs, etc. */
  attachments?: CreateOrderAttachmentDto[];
};

/** Solicitação citada na atividade do projeto. */
export type ProjectActivityItem = {
  orderId: string;
  title: string;
  projectSlug: string | null;
  workSessionId: string | null;
};

/** Quem usa a pasta da sessão (projeto ou cópia isolada) e quem espera a vez. */
export type ProjectActivity = {
  /**
   * running = agente trabalhando; decision = diff amplo esperando o usuário
   * manter ou desfazer (a fila só anda depois disso).
   */
  current: (ProjectActivityItem & { kind: 'running' | 'decision' }) | null;
  queue: ProjectActivityItem[];
  /** Solicitações ativas nas outras pastas deste projeto: não seguram esta fila. */
  parallel: (ProjectActivityItem & {
    kind: 'running' | 'decision' | 'queued';
  })[];
};

export type ListOrdersQuery = {
  projectSlug?: string;
  workSessionId?: string;
  /** Filtra por status exato (ex.: needs_confirmation para retomada). */
  status?: OrderStatus;
};

export type ConfirmOrderDto = {
  confirmed?: boolean;
  /** Permite definir/corrigir o projeto na confirmação (ex.: sticky ausente). */
  projectSlug?: string | null;
  /** Mensagem de commit definida/editada na confirmação. */
  commitMessage?: string | null;
  /**
   * Alternativa escolhida na UI (“Interpretei X — quis Y?”).
   * Pode ser slug de projeto ou ação (review/commit/…).
   */
  selectedAlternative?: string | null;
};

/** Resposta estruturada a um `userAsk` (perguntas/definições/portão). */
export type AnswerAskDto = {
  answers: Array<{ itemId: string; value: string }>;
};

export type DeferOrderDto = {
  /** Minutos até voltar à fila (default 60, máx 24h). */
  minutes?: number;
  reason?: string | null;
};

export type OrderInboxItem = Order & {
  /** true se ainda está no período de adiamento. */
  isDeferred: boolean;
  priority: number;
};

export type OrderInboxGroup = {
  projectSlug: string | null;
  items: OrderInboxItem[];
};

export type OrderInbox = {
  groups: OrderInboxGroup[];
  total: number;
};

/** Transições válidas de executionState (phase operacional). */
export const VALID_EXECUTION_TRANSITIONS: Record<
  OrderExecutionState,
  OrderExecutionState[]
> = {
  idle: ['processing', 'waiting_confirmation', 'finished'],
  processing: [
    'waiting_confirmation',
    'running',
    'finished',
    'retrying',
  ],
  waiting_confirmation: [
    'processing',
    'running',
    'finished',
    'retrying',
  ],
  retrying: [
    'processing',
    'waiting_confirmation',
    'running',
    'finished',
  ],
  running: ['finished', 'retrying'],
  finished: ['processing', 'retrying', 'waiting_confirmation'],
};

/** Arquivos alterados pelo agente (diff base → resultado, ou → agora se rodando). */
export type OrderChanges = {
  available: boolean;
  /** Motivo quando `available=false`. */
  reason: string | null;
  /** true quando comparado ao working tree atual (solicitação em execução). */
  live: boolean;
  /**
   * Diff acumula solicitação(ões) anterior(es) da cadeia retry/failover
   * (`retriedFromOrderId`).
   */
  inherited: boolean;
  files: ChangedFile[];
  /** Total real (files pode vir cortado em MAX_CHANGED_FILES). */
  total: number;
  additions: number;
  deletions: number;
};
