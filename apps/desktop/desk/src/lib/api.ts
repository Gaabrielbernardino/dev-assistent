function resolveApiUrl(): string {
  const fromEnv = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  return "http://127.0.0.1:3001";
}

const API_URL = resolveApiUrl();

const API_HTML_HINT =
  "A mesa recebeu HTML em vez da API (porta da API ocupada por outro app, ou API fora do ar). Feche outros Vite/Next na porta 3001 e reabra o Dev Assistant.";

export type AgentBackendId =
  | "cursor"
  | "antigravity"
  | "claude-code"
  | "codex"
  | "ollama";

export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  methodologyId?: string;
  currentStageId?: string;
  localPath: string | null;
  agentProvider?: AgentBackendId | null;
  providerSessionId?: string | null;
  cursorAgentId: string | null;
  createdAt: string;
};

function looksLikeHtml(raw: string): boolean {
  const head = raw.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith("<!doctype") || head.startsWith("<html");
}

async function readJsonBody<T>(response: Response): Promise<T> {
  const raw = await response.text();
  if (!raw) {
    return undefined as T;
  }
  if (looksLikeHtml(raw)) {
    throw new Error(API_HTML_HINT);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(
      `Resposta inválida da API (${response.status}). ${API_HTML_HINT}`,
    );
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `Erro ${response.status}`;
    try {
      const body = await readJsonBody<{ message?: string | string[] }>(response);
      if (Array.isArray(body?.message)) {
        message = body.message.join(", ");
      } else if (body?.message) {
        message = body.message;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("HTML")) {
        throw err;
      }
      // keep default
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return readJsonBody<T>(response);
}

export function listProjects() {
  return request<Project[]>("/projects");
}

export type ProjectFileContent = {
  path: string;
  content: string;
  truncated: boolean;
  size: number;
};

/** `workSessionId`: a API usa a cópia isolada quando a sessão tem uma. */
export function getProjectFile(
  projectIdOrSlug: string,
  filePath: string,
  workSessionId?: string | null,
) {
  const q = new URLSearchParams({ path: filePath });
  if (workSessionId) q.set("workSessionId", workSessionId);
  return request<ProjectFileContent>(
    `/projects/${encodeURIComponent(projectIdOrSlug)}/files?${q}`,
  );
}

export type ProjectTree = {
  files: string[];
  dirs: string[];
  ignored: string[];
  total: number;
  truncated: boolean;
};

function workSessionQuery(workSessionId?: string | null): string {
  return workSessionId
    ? `?workSessionId=${encodeURIComponent(workSessionId)}`
    : "";
}

export function getProjectTree(
  projectIdOrSlug: string,
  workSessionId?: string | null,
) {
  return request<ProjectTree>(
    `/projects/${encodeURIComponent(projectIdOrSlug)}/tree${workSessionQuery(workSessionId)}`,
  );
}

export type ProjectFileWriteResult = {
  path: string;
  size: number;
};

export function putProjectFile(
  projectIdOrSlug: string,
  filePath: string,
  content: string,
  workSessionId?: string | null,
) {
  return request<ProjectFileWriteResult>(
    `/projects/${encodeURIComponent(projectIdOrSlug)}/files${workSessionQuery(workSessionId)}`,
    {
      method: "PUT",
      body: JSON.stringify({ path: filePath, content }),
    },
  );
}

export function createProject(input: {
  name: string;
  speakableAlias: string;
  slug?: string;
  localPath?: string;
}) {
  return request<Project>("/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createBlankProject(input: {
  name: string;
  speakableAlias?: string;
  parentPath: string;
}) {
  return request<Project>("/projects/blank", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function cloneProject(input: {
  repoUrl: string;
  parentPath: string;
  name?: string;
  speakableAlias?: string;
}) {
  return request<Project>("/projects/clone", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateProject(
  id: string,
  input: {
    name?: string;
    speakableAlias?: string;
    slug?: string;
    localPath?: string | null;
  },
) {
  return request<Project>(`/projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteProject(id: string) {
  return request<void>(`/projects/${id}`, { method: "DELETE" });
}

export type OrderStatus =
  | "accepted_stub"
  | "needs_confirmation"
  | "running"
  | "done"
  | "failed"
  | "cancelled"
  | "undone"
  | "error"
  | "rejected";

export type OrderRisk = "low" | "medium" | "high";
export type OrderExecutionState =
  | "idle"
  | "processing"
  | "waiting_confirmation"
  | "retrying"
  | "running"
  | "finished";

export type OrderDecisionAction = "confirm" | "reject";

export type OrderDecisionAudit = {
  action: OrderDecisionAction;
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

export type OrderFollowUp = {
  label: string;
  utterance: string;
  recommended?: boolean;
};

export type ModelParam = { id: string; value: string };

export type ModelSelection = {
  id: string;
  params?: ModelParam[];
};

/** Manual = agente/modelo escolhidos na mesa; Inteligente = roteador por solicitação. */
export type RoutingMode = "manual" | "smart";
export type RoutingPreference = "economy" | "balanced" | "quality";
export type ModelTier = "light" | "standard" | "heavy";

export type OrderModelRouting = {
  tier: ModelTier;
  baseTier: ModelTier;
  preference: RoutingPreference;
  provider: AgentBackendId;
  score: number;
  signals: string[];
  reason: string;
  model: ModelSelection | null;
  policyVersion: number;
};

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
    usage: OrderAgentUsage["usage"];
    costUsd: number | null;
  }>;
};

export type OrderAgentProgress = {
  phase: string;
  detail: string | null;
  toolName: string | null;
  lastEventAt: string;
  eventCount: number;
  runUsage?: OrderAgentUsage | null;
  /** Texto parcial da resposta (stream) — Modo Chat. */
  assistantText?: string | null;
};

export type OrderAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path: string;
};

export type CreateOrderAttachment = {
  name: string;
  mimeType?: string;
  contentBase64: string;
};

export type OrderErrorClass =
  | "transient"
  | "permission"
  | "ambiguity"
  | "fatal";

export type MesaAskOption = {
  id: string;
  label: string;
  recommended?: boolean;
};

export type MesaAskItem = {
  id: string;
  prompt: string;
  options?: MesaAskOption[];
  allowCustom?: boolean;
};

export type MesaAsk = {
  kind: "questions" | "definitions" | "gate";
  title: string;
  summary?: string;
  checklist?: string[];
  items: MesaAskItem[];
};

export type OrderSubAgentRun = {
  subOrderId: string;
  capability: string;
  provider: string | null;
  status: "running" | "done" | "failed" | "cancelled" | "rejected";
  task: string;
  summary: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type Order = {
  id: string;
  utterance: string;
  source: "voice" | "text" | "device";
  projectSlug: string | null;
  intent: string | null;
  interpretedAction?: string | null;
  confidence: number;
  risk?: OrderRisk;
  reason?: string | null;
  alternatives?: string[];
  highImpact: boolean;
  /** utterance | operation (pré) ou diff (pós-execução). */
  highImpactSource?: "utterance" | "operation" | "diff" | null;
  status: OrderStatus;
  executionState?: OrderExecutionState;
  errorClass?: OrderErrorClass | null;
  errorNextStep?: string | null;
  interpretationErrorCode?: string | null;
  retriedFromOrderId?: string | null;
  /** Solicitação criado pelo failover automático de cota/auth. */
  quotaFailover?: boolean;
  gitBranch?: string | null;
  /** Cópia isolada onde rodou; null = pasta do projeto. */
  worktreePath?: string | null;
  deferredUntil?: string | null;
  deferReason?: string | null;
  confirmationPrompt: string | null;
  /** Perguntas/definições/portão do agente — responder via answerOrderAsk. */
  userAsk?: MesaAsk | null;
  /** Passo do Modo Construir que gerou esta solicitação. */
  buildStepRef?: { goalId: string; stepId: string } | null;
  /** Tradutor de efeito: “Vou …”. */
  effectSummary?: string | null;
  /** Tradutor de efeito: “Não vou …”. */
  limitsSummary?: string | null;
  /** O agente mudou o histórico git numa solicitação que não autorizava. */
  limitViolation?: boolean;
  commitMessage?: string | null;
  message: string | null;
  agentSummary: string | null;
  followUps?: OrderFollowUp[];
  agentProgress?: OrderAgentProgress | null;
  agentUsage?: OrderAgentUsage | null;
  /** Sub-agents read-only (research/review) acionados pelo agente. */
  subAgents?: OrderSubAgentRun[];
  /** Entrou na fila do projeto; só existe com status accepted_stub. */
  queuedAt?: string | null;
  executionStartedAt?: string | null;
  /** Snapshot do modelo desta solicitação (Detalhes após failover). */
  modelSelection?: ModelSelection | null;
  agentProvider?: AgentBackendId | "local" | null;
  routing?: RoutingDecision | null;
  routingMode?: RoutingMode | null;
  /** Decisão do roteador de modelo (só no modo Inteligente). */
  modelRouting?: OrderModelRouting | null;
  agentRunId: string | null;
  agentId: string | null;
  workSessionId: string | null;
  undoBaseline: string | null;
  attachments?: OrderAttachment[];
  decisionAudit?: OrderDecisionAudit | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkSession = {
  id: string;
  projectSlug: string;
  title: string;
  agentProvider?: AgentBackendId;
  providerSessionId?: string | null;
  cursorAgentId: string | null;
  /** Resumo acumulado da sessão (continuidade do harness). */
  contextSummary?: string | null;
  /** Cópia isolada (git worktree); null = trabalha na pasta do projeto. */
  worktree?: {
    path: string;
    cwd: string;
    branch: string;
    baseBranch: string | null;
    uncommittedAtCreation: number;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export function createOrder(input: {
  utterance: string;
  source?: "voice" | "text" | "device";
  projectSlug?: string | null;
  workSessionId?: string | null;
  /** Continuação / próximo passo: herda modelo, provider e sessão do pai. */
  inheritFromOrderId?: string | null;
  attachments?: CreateOrderAttachment[];
}) {
  return request<Order>("/orders", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Baixa URL pública via API (anexo do @ web no composer). */
export function fetchUrlAttachment(url: string) {
  return request<CreateOrderAttachment & { size: number; url: string }>(
    "/orders/attachments/from-url",
    {
      method: "POST",
      body: JSON.stringify({ url }),
    },
  );
}

export type BuildCapability =
  | "code"
  | "review"
  | "tests"
  | "ui"
  | "docs"
  | "research"
  | "git";

export type BuildGoalStatus =
  | "awaiting_plan_confirmation"
  | "active"
  | "completed"
  | "cancelled";

export type BuildStepStatus =
  | "pending"
  | "running"
  | "needs_confirmation"
  | "done"
  | "failed"
  | "skipped";

export type RoutingReason =
  | "preferred"
  | "pinned_order"
  | "pinned_session"
  | "pinned_project"
  | "fallback_not_ready"
  | "fallback_quota"
  | "none_ready"
  | "direct_git";

export type RoutingDecision = {
  capability: BuildCapability;
  provider: AgentBackendId | null;
  reason: RoutingReason;
  fallbackFrom: AgentBackendId | null;
  policyVersion: number;
  notice: string | null;
};

export type BuildStep = {
  id: string;
  index: number;
  title: string;
  instruction: string;
  effectSummary: string;
  limitsSummary: string | null;
  capability: BuildCapability;
  highImpact: boolean;
  recipeId?: string | null;
  routing?: RoutingDecision | null;
  status: BuildStepStatus;
  orderIds: string[];
  milestoneIds: string[];
};

export type BuildMilestone = {
  id: string;
  label: string;
  status: "pending" | "done" | "failed";
  evidence: string | null;
};

export type BuildGoal = {
  id: string;
  projectSlug: string;
  workSessionId: string | null;
  utterance: string;
  source: "voice" | "text" | "device";
  title: string;
  status: BuildGoalStatus;
  planSummary: string;
  plannerId: string;
  recipeId?: string | null;
  steps: BuildStep[];
  milestones: BuildMilestone[];
  planConfirmedAt: string | null;
  cancelledAt: string | null;
  stageSuggestion?: {
    stageId: string;
    label: string;
    reason: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type CopyPatternAsk = {
  sourceProjectSlug: string;
  targetProjectSlug: string;
  patternHint: string;
};

export type MethodologyAsk =
  | { kind: "import_skill"; source: "local" | "github"; ref: string }
  | { kind: "create_custom"; label: string }
  | { kind: "use_auto" }
  | { kind: "prompt_choice" };

export type BuildDetection = {
  isBuildGoal: boolean;
  recipe: {
    query: string;
    recipeId: string | null;
    projectSlug: string | null;
    suggestions: string[];
  } | null;
  copyPattern?: CopyPatternAsk | null;
  methodology?: MethodologyAsk | null;
};

export type MethodologyStage = {
  id: string;
  label: string;
  description: string;
  allows: string[];
  exit: string;
  requiresApprovalToLeave: boolean;
  extraGates: string[];
  defaultCapability: BuildCapability | null;
};

export type Methodology = {
  id: string;
  kind: "auto" | "skill" | "custom";
  label: string;
  source: { type: string; ref?: string };
  stages: MethodologyStage[];
  snapshotVersion: number;
};

export type MethodologyProposal = Methodology & {
  status: "proposed" | "active";
  warnings: string[];
  importedAt: string;
  updatedAt: string;
};

export function detectBuildGoal(utterance: string) {
  return request<BuildDetection>("/build/detect", {
    method: "POST",
    body: JSON.stringify({ utterance }),
  });
}

export type BuildRecipe = {
  id: string;
  title: string;
  description: string;
  speakableAliases: string[];
  allowedStages: string[];
  requiresConfirmation: boolean;
  origin: "builtin" | "methodology";
  methodologyId: string | null;
  steps: {
    title: string;
    effectSummary: string;
    capability: BuildCapability;
    highImpact: boolean;
  }[];
};

export function listBuildRecipes() {
  return request<BuildRecipe[]>("/build/recipes");
}

export function applyBuildRecipe(
  recipeId: string,
  input: {
    source?: "voice" | "text" | "device";
    projectSlug?: string | null;
    workSessionId?: string | null;
    utterance?: string | null;
  },
) {
  return request<BuildGoal>(
    `/build/recipes/${encodeURIComponent(recipeId)}/apply`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function copyPattern(input: CopyPatternAsk & {
  source?: "voice" | "text" | "device";
  workSessionId?: string | null;
}) {
  return request<Order>("/build/copy-pattern", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listMethodologies() {
  return request<Methodology[]>("/methodologies");
}

export function listMethodologyProposals() {
  return request<MethodologyProposal[]>("/methodologies/proposals");
}

export function importMethodology(input: {
  source: "local" | "github" | "file";
  ref: string;
  projectSlug?: string | null;
}) {
  return request<MethodologyProposal>("/methodologies/import", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function confirmMethodologyImport(
  id: string,
  input: {
    stages?: MethodologyStage[];
    label?: string;
    applyToProjectSlug?: string | null;
  } = {},
) {
  return request<MethodologyProposal>(
    `/methodologies/${encodeURIComponent(id)}/confirm-import`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function createCustomMethodology(input: {
  label: string;
  fromId?: string;
  stages?: MethodologyStage[];
}) {
  return request<MethodologyProposal>("/methodologies", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function patchMethodology(
  id: string,
  input: { label?: string; stages?: MethodologyStage[] },
) {
  return request<MethodologyProposal>(
    `/methodologies/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

export function exportMethodology(id: string) {
  return request<{ methodologyJson: string; skillMd: string }>(
    `/methodologies/${encodeURIComponent(id)}/export`,
  );
}

export function applyMethodologyToProject(
  methodologyId: string,
  input: { projectSlug: string; confirm?: boolean; stageId?: string },
) {
  return request<{
    projectSlug: string;
    methodologyId: string;
    currentStageId: string;
    mapping: Array<{ from: string | null; to: string }>;
    needsConfirmation?: boolean;
    message?: string;
  }>(`/methodologies/${encodeURIComponent(methodologyId)}/apply`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listBuildGoals(projectSlug?: string) {
  const q = projectSlug
    ? `?projectSlug=${encodeURIComponent(projectSlug)}`
    : "";
  return request<BuildGoal[]>(`/build/goals${q}`);
}

export function createBuildGoal(input: {
  utterance: string;
  source?: "voice" | "text" | "device";
  projectSlug?: string | null;
  workSessionId?: string | null;
}) {
  return request<BuildGoal>("/build/goals", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function confirmBuildPlan(id: string) {
  return request<BuildGoal>(`/build/goals/${id}/confirm-plan`, {
    method: "POST",
  });
}

export function advanceBuildGoal(id: string) {
  return request<BuildGoal>(`/build/goals/${id}/advance`, {
    method: "POST",
  });
}

export function setProjectStage(
  idOrSlug: string,
  input: { stageId: string; fromSuggestion?: boolean },
) {
  return request<Project>(`/projects/${encodeURIComponent(idOrSlug)}/stage`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function cancelBuildGoal(id: string) {
  return request<BuildGoal>(`/build/goals/${id}/cancel`, { method: "POST" });
}

export function listWorkSessions(projectSlug?: string) {
  const q = projectSlug
    ? `?projectSlug=${encodeURIComponent(projectSlug)}`
    : "";
  return request<WorkSession[]>(`/work-sessions${q}`);
}

export function createWorkSession(input: {
  projectSlug: string;
  title?: string;
  /** Trabalha numa cópia isolada do projeto, em paralelo com as outras sessões. */
  isolated?: boolean;
}) {
  return request<WorkSession>("/work-sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Mantém o projeto ativo; zera contexto LLM e substitui a work session. */
export function resetWorkSessionContext() {
  return request<WorkSession>("/work-sessions/reset-context", {
    method: "POST",
  });
}

/** Reusa a ativa/última do projeto ou cria a primeira (sem duplicar). */
export function ensureWorkSession(projectSlug: string) {
  return request<WorkSession>("/work-sessions/ensure", {
    method: "POST",
    body: JSON.stringify({ projectSlug }),
  });
}

export function activateWorkSession(id: string) {
  return request<WorkSession>(`/work-sessions/${id}/activate`, {
    method: "POST",
  });
}

/** Trabalho que só existe na cópia isolada; null = a sessão não tem cópia própria. */
export type WorktreeWork = { files: number; commits: number };

export function getWorktreeWork(id: string) {
  return request<{ work: WorktreeWork | null }>(
    `/work-sessions/${id}/worktree-work`,
  );
}

export type WorktreeIntegration = {
  branch: string;
  targetBranch: string | null;
  baseBranch: string | null;
  files: string[];
  uncommitted: number;
  conflicts: string[];
  blockers: string[];
};

export function getWorktreeIntegration(id: string) {
  return request<WorktreeIntegration>(`/work-sessions/${id}/integration`);
}

export function integrateWorktree(id: string, message: string) {
  return request<{ targetBranch: string; files: number }>(
    `/work-sessions/${id}/integrate`,
    { method: "POST", body: JSON.stringify({ message }) },
  );
}

export function deleteWorkSession(
  id: string,
  options: { discard?: boolean } = {},
) {
  return request<{
    ok: true;
    activatedId: string | null;
    recoveryRefs: string[];
  }>(`/work-sessions/${id}${options.discard ? "?discard=1" : ""}`, {
    method: "DELETE",
  });
}

export function getOrder(id: string) {
  return request<Order>(`/orders/${id}`);
}

export type ChangedFileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed";

export type ChangedFile = {
  path: string;
  oldPath: string | null;
  status: ChangedFileStatus;
  additions: number | null;
  deletions: number | null;
};

export type OrderChanges = {
  available: boolean;
  reason: string | null;
  live: boolean;
  /** Diff acumula solicitação(ões) anterior(es) (retry/failover). */
  inherited?: boolean;
  files: ChangedFile[];
  total: number;
  additions: number;
  deletions: number;
};

export type FileDiff = {
  path: string;
  patch: string;
  truncated: boolean;
  binary: boolean;
};

export function getOrderChanges(id: string) {
  return request<OrderChanges>(`/orders/${encodeURIComponent(id)}/changes`);
}

export function getOrderChangeDiff(id: string, filePath: string) {
  const q = new URLSearchParams({ path: filePath });
  return request<FileDiff>(
    `/orders/${encodeURIComponent(id)}/changes/diff?${q}`,
  );
}

/** Atualiza o snapshot de arquivos da solicitação após edição manual na mesa. */
export function refreshOrderChanges(id: string) {
  return request<Order>(
    `/orders/${encodeURIComponent(id)}/changes/refresh`,
    { method: "POST" },
  );
}

export function confirmOrder(
  id: string,
  body: {
    projectSlug?: string | null;
    confirmed?: boolean;
    commitMessage?: string | null;
    selectedAlternative?: string | null;
  } = {},
) {
  return request<Order>(`/orders/${id}/confirm`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function answerOrderAsk(
  id: string,
  body: { answers: Array<{ itemId: string; value: string }> },
) {
  return request<Order>(`/orders/${encodeURIComponent(id)}/answer-ask`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function rejectOrder(id: string) {
  return request<Order>(`/orders/${id}/reject`, { method: "POST" });
}

export function cancelOrder(id: string) {
  return request<Order>(`/orders/${id}/cancel`, { method: "POST" });
}

export function retryOrder(id: string) {
  return request<Order>(`/orders/${id}/retry`, { method: "POST" });
}

export function deferOrder(
  id: string,
  body: { minutes?: number; reason?: string | null } = {},
) {
  return request<Order>(`/orders/${id}/defer`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export type OrderInboxItem = Order & {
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

export function getOrdersInbox() {
  return request<OrderInbox>("/orders/inbox");
}

export function clearOrdersInbox() {
  return request<{
    cleared: number;
    rejected: number;
    dismissed: number;
  }>("/orders/inbox/clear", { method: "POST" });
}

export type AuditTrailExport = {
  exportedAt: string;
  version: 1;
  filters: {
    from: string | null;
    to: string | null;
    projectSlug: string | null;
  };
  orders: Array<Record<string, unknown>>;
};

export function exportAuditTrail(filters?: {
  from?: string;
  to?: string;
  projectSlug?: string;
}) {
  const params = new URLSearchParams();
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.projectSlug) params.set("projectSlug", filters.projectSlug);
  const q = params.toString();
  return request<AuditTrailExport>(
    `/orders/export/audit-trail${q ? `?${q}` : ""}`,
  );
}

export type ReliabilityBucket = {
  key?: string;
  orders: number;
  successRate: number;
  medianTimeToResolutionMs: number | null;
  confirmationRate: number;
  cancelRate: number;
  rejectRate: number;
};

export type ReliabilityMetrics = {
  period: { from: string; to: string };
  projectSlug: string | null;
  totals: ReliabilityBucket;
  byIntent: Array<ReliabilityBucket & { key: string }>;
  byProject: Array<ReliabilityBucket & { key: string }>;
  byInterpretationError: Array<{ code: string; count: number }>;
  byHighImpactSource: Array<{ source: string; count: number }>;
};

export function getReliabilityMetrics(filters?: {
  from?: string;
  to?: string;
  projectSlug?: string;
}) {
  const params = new URLSearchParams();
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.projectSlug) params.set("projectSlug", filters.projectSlug);
  const q = params.toString();
  return request<ReliabilityMetrics>(
    `/orders/metrics/reliability${q ? `?${q}` : ""}`,
  );
}

export function undoOrder(id: string) {
  return request<Order>(`/orders/${id}/undo`, { method: "POST" });
}

export type ProjectActivityItem = {
  orderId: string;
  title: string;
  projectSlug: string | null;
  workSessionId: string | null;
};

export type ProjectActivity = {
  /** decision = diff amplo esperando manter/desfazer; segura a fila. */
  current: (ProjectActivityItem & { kind: "running" | "decision" }) | null;
  queue: ProjectActivityItem[];
  /** Ativas em outras pastas do projeto; não seguram esta fila. */
  parallel: (ProjectActivityItem & {
    kind: "running" | "decision" | "queued";
  })[];
};

/** Quem está usando a pasta da sessão, a fila e o que roda em paralelo. */
export function getProjectActivity(
  projectSlug: string,
  workSessionId?: string | null,
) {
  const q = new URLSearchParams({ projectSlug });
  if (workSessionId) q.set("workSessionId", workSessionId);
  return request<ProjectActivity>(`/orders/activity?${q}`);
}

export function listOrders(filters?: {
  projectSlug?: string;
  workSessionId?: string;
  status?: OrderStatus;
}) {
  const params = new URLSearchParams();
  if (filters?.projectSlug) {
    params.set("projectSlug", filters.projectSlug);
  }
  if (filters?.workSessionId) {
    params.set("workSessionId", filters.workSessionId);
  }
  if (filters?.status) {
    params.set("status", filters.status);
  }
  const q = params.toString();
  return request<Order[]>(`/orders${q ? `?${q}` : ""}`);
}

export type CursorModelInfo = {
  id: string;
  displayName: string;
  description?: string;
  parameters?: Array<{
    id: string;
    displayName?: string;
    values: Array<{ value: string; displayName?: string }>;
  }>;
};

export type DeskSession = {
  activeProjectSlug: string | null;
  activeWorkSessionId: string | null;
  modelSelection?: ModelSelection | null;
  modelSelectionByProvider?: Partial<
    Record<AgentBackendId, ModelSelection>
  > | null;
  agentProvider?: AgentBackendId | null;
  routingMode?: RoutingMode;
  routingPreference?: RoutingPreference;
  activeBranch: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
  ttlMinutes: number;
  active: boolean;
};

export function getSession() {
  return request<DeskSession>("/session");
}

export function clearSession() {
  return request<DeskSession>("/session", { method: "DELETE" });
}

export type GitBranchInfo = {
  name: string;
  current: boolean;
  scope: "local" | "remote";
  remoteRef?: string;
  /** Path do worktree que já tem esta branch (lock do Git). */
  lockedByWorktree?: string | null;
};

export type GitBranchList = {
  current: string | null;
  branches: GitBranchInfo[];
  dirty: boolean;
};

export function listSessionBranches(options: { refresh?: boolean } = {}) {
  const q = options.refresh ? "?refresh=1" : "";
  return request<GitBranchList>(`/session/branches${q}`);
}

export function setSessionBranch(name: string) {
  return request<DeskSession>("/session/branch", {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
}

export type GitActionId =
  | "status"
  | "diff"
  | "log"
  | "fetch"
  | "pull"
  | "add"
  | "push"
  | "stash-list"
  | "stash-push"
  | "stash-pop";

export type GitRunResult = {
  ok: boolean;
  command: string;
  code: number;
  stdout: string;
  stderr: string;
};

export function runSessionGit(body: {
  action?: GitActionId;
  input?: string;
  argv?: string[];
}) {
  return request<GitRunResult>("/session/git", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export type ConflictOpKind = "merge" | "rebase" | "cherry-pick" | "none";

export type ConflictFileInfo = {
  path: string;
  xy: string;
};

export type ConflictStatus = {
  kind: ConflictOpKind;
  files: ConflictFileInfo[];
  inProgress: boolean;
};

export type ConflictBlockChoice = "ours" | "theirs" | "both";

export type ConflictSegment =
  | { kind: "text"; text: string }
  | {
      kind: "conflict";
      id: number;
      oursLabel: string;
      theirsLabel: string;
      ours: string;
      theirs: string;
    };

export type ConflictFileView = {
  path: string;
  xy: string;
  binary: boolean;
  hasMarkers: boolean;
  segments: ConflictSegment[];
  raw: string | null;
};

export function getSessionConflicts() {
  return request<ConflictStatus>("/session/git/conflicts");
}

export function getSessionConflictFile(filePath: string) {
  const q = new URLSearchParams({ path: filePath });
  return request<ConflictFileView>(`/session/git/conflicts/file?${q}`);
}

export function resolveSessionConflict(body: {
  path: string;
  choice?: "ours" | "theirs";
  blockChoices?: Record<string, ConflictBlockChoice>;
  content?: string;
}) {
  return request<{ ok: true; path: string; status: ConflictStatus }>(
    "/session/git/conflicts/resolve",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function continueSessionConflicts() {
  return request<{ ok: boolean; summary: string; status: ConflictStatus }>(
    "/session/git/conflicts/continue",
    { method: "POST", body: "{}" },
  );
}

export function abortSessionConflicts() {
  return request<{ ok: boolean; summary: string; status: ConflictStatus }>(
    "/session/git/conflicts/abort",
    { method: "POST", body: "{}" },
  );
}

export type ProjectMcpInfo = {
  id: string;
  transport: "url" | "command" | "unknown";
  detail: string | null;
  source: string;
  scope: "project" | "user";
};

export type ProjectSkillInfo = {
  id: string;
  name: string;
  description: string | null;
  path: string;
  scope: "project" | "user";
};

export type ProjectTooling = {
  projectPath: string;
  mcps: ProjectMcpInfo[];
  skills: ProjectSkillInfo[];
  sources: string[];
};

export function listSessionTooling() {
  return request<ProjectTooling>("/session/tooling");
}

export function listCursorModels() {
  return request<{ models: CursorModelInfo[]; source: "live" | "fallback" }>(
    "/cursor/models",
  );
}

export function listAgentModels(provider?: AgentBackendId) {
  const q = provider ? `?provider=${encodeURIComponent(provider)}` : "";
  return request<{
    provider: AgentBackendId;
    models: CursorModelInfo[];
    source: "live" | "fallback" | "none";
  }>(`/agent/models${q}`);
}

export type AgentBackendInfo = {
  id: AgentBackendId;
  label: string;
  supportsModels: boolean;
};

export type ProviderAuthMode = "apiKey" | "cli" | "none";

export type AgentLoginAction =
  | {
      kind: "cli-login";
      label: string;
      utterance: string;
    }
  | {
      kind: "external";
      label: string;
      url: string;
    };

export type AgentBackendStatus = AgentBackendInfo & {
  summary: string;
  docsUrl: string;
  installSteps: string[];
  verifyCommand: string;
  authMode: ProviderAuthMode;
  ready: boolean;
  installed: boolean;
  resolvedBin: string | null;
  detail: string | null;
  defaultBin?: string | null;
  requiresApiKey?: boolean;
  apiKeyEnv?: string;
  loginHint?: string;
  apiKeyMasked: string | null;
  apiKeyConfigured: boolean;
  configuredBinPath: string | null;
  loginAction: AgentLoginAction | null;
};

export function listAgentBackends(opts?: { fresh?: boolean }) {
  const query = opts?.fresh ? "?fresh=1" : "";
  return request<{ backends: AgentBackendStatus[]; default: AgentBackendId }>(
    `/agent/backends${query}`,
  );
}

export type DeskLoginPhase =
  | "idle"
  | "starting"
  | "awaiting_browser"
  | "awaiting_code"
  | "succeeded"
  | "failed"
  | "cancelled";

export type DeskLoginStatus = {
  target: AgentBackendId;
  label: string;
  phase: DeskLoginPhase;
  detail: string | null;
  openedUrl: string | null;
  needsAuthCode?: boolean;
  startedAt: string | null;
  finishedAt: string | null;
};

/** Login CLI direto (sem criar solicitação na mesa). */
export function startAgentBackendLogin(id: AgentBackendId) {
  return request<{ ok: boolean; login: DeskLoginStatus }>(
    `/agent/backends/${encodeURIComponent(id)}/login`,
    { method: "POST" },
  );
}

export function getAgentBackendLogin(id: AgentBackendId) {
  return request<{ login: DeskLoginStatus }>(
    `/agent/backends/${encodeURIComponent(id)}/login`,
  );
}

export function cancelAgentBackendLogin(id: AgentBackendId) {
  return request<{ ok: boolean; login: DeskLoginStatus }>(
    `/agent/backends/${encodeURIComponent(id)}/login`,
    { method: "DELETE" },
  );
}

export function submitAgentBackendLoginCode(
  id: AgentBackendId,
  code: string,
) {
  return request<{ ok: boolean; login: DeskLoginStatus }>(
    `/agent/backends/${encodeURIComponent(id)}/login/code`,
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
  );
}

export type PlanKind =
  | "free"
  | "pro"
  | "team"
  | "api"
  | "chatgpt"
  | "demo"
  | "unknown";

export type UsageBucket = {
  id: string;
  label: string;
  usedPercent: number;
  remainingFraction: number | null;
  resetAt: string | null;
  window: string | null;
  description: string | null;
};

export type ProviderAccountUsage = {
  provider: AgentBackendId;
  label: string;
  ready: boolean;
  planLabel: string;
  planKind: PlanKind;
  updatedAt: string;
  source: "live" | "inferred" | "unavailable";
  detail: string | null;
  buckets: UsageBucket[];
};

export type AccountUsageSnapshot = {
  updatedAt: string;
  providers: ProviderAccountUsage[];
};

export function listAccountUsage() {
  return request<AccountUsageSnapshot>("/agent/usage");
}

export function updateAgentBackendConfig(
  id: AgentBackendId,
  body: {
    binPath?: string | null;
    apiKey?: string | null;
    clearApiKey?: boolean;
  },
) {
  return request<{
    ok: true;
    backend: AgentBackendStatus;
    default: AgentBackendId;
  }>(`/agent/backends/${id}/config`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function setSessionProvider(id: AgentBackendId | null) {
  return request<DeskSession>("/session/provider", {
    method: "PUT",
    body: JSON.stringify({ id }),
  });
}

export function setSessionModel(selection: ModelSelection) {
  return request<DeskSession>("/session/model", {
    method: "PUT",
    body: JSON.stringify(selection),
  });
}

export function setSessionRouting(patch: {
  mode?: RoutingMode;
  preference?: RoutingPreference;
}) {
  return request<DeskSession>("/session/routing", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export type TelemetryConsent = "unset" | "accepted" | "declined";

export type AppSettings = {
  requireHighImpactConfirmation: boolean;
  nativeDecisionPopup: boolean;
  recordDecisionAudit: boolean;
  telemetryConsent: TelemetryConsent;
  telemetryEnabled: boolean;
  updatedAt: string | null;
};

export type UpdateAppSettings = Partial<
  Pick<
    AppSettings,
    | "requireHighImpactConfirmation"
    | "nativeDecisionPopup"
    | "recordDecisionAudit"
    | "telemetryConsent"
    | "telemetryEnabled"
  >
>;

export function getSettings() {
  return request<AppSettings>("/settings");
}

export function updateSettings(patch: UpdateAppSettings) {
  return request<AppSettings>("/settings", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

