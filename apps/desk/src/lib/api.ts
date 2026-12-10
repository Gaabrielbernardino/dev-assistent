const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ??
  "http://127.0.0.1:3001";

export type AgentBackendId =
  | "cursor"
  | "antigravity"
  | "claude-code"
  | "codex";

export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  localPath: string | null;
  agentProvider?: AgentBackendId | null;
  providerSessionId?: string | null;
  cursorAgentId: string | null;
  createdAt: string;
};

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
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join(", ");
      } else if (body.message) {
        message = body.message;
      }
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function listProjects() {
  return request<Project[]>("/projects");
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
  status: OrderStatus;
  executionState?: OrderExecutionState;
  errorClass?: OrderErrorClass | null;
  errorNextStep?: string | null;
  interpretationErrorCode?: string | null;
  retriedFromOrderId?: string | null;
  gitBranch?: string | null;
  deferredUntil?: string | null;
  deferReason?: string | null;
  confirmationPrompt: string | null;
  commitMessage?: string | null;
  message: string | null;
  agentSummary: string | null;
  followUps?: OrderFollowUp[];
  agentProgress?: OrderAgentProgress | null;
  agentUsage?: OrderAgentUsage | null;
  executionStartedAt?: string | null;
  agentProvider?: AgentBackendId | "local" | null;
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
  worktreePath?: string | null;
  branch?: string | null;
  baseBranch?: string | null;
  trailRunId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export function createOrder(input: {
  utterance: string;
  source?: "voice" | "text" | "device";
  projectSlug?: string | null;
  workSessionId?: string | null;
  attachments?: CreateOrderAttachment[];
}) {
  return request<Order>("/orders", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listWorkSessions(projectSlug?: string) {
  const q = projectSlug
    ? `?projectSlug=${encodeURIComponent(projectSlug)}`
    : "";
  return request<WorkSession[]>(`/work-sessions${q}`);
}

export type TrailLane =
  | "planned"
  | "working"
  | "needs_you"
  | "in_review"
  | "ready_to_merge"
  | "done";

export type TrailWorkerCard = {
  id: string;
  trailRunId: string | null;
  workSessionId: string;
  projectSlug: string;
  title: string;
  sortOrder: number;
  branch: string | null;
  worktreePath: string | null;
  baseBranch: string | null;
  agentProvider: AgentBackendId;
  prUrl: string | null;
  ciStatus: "unknown" | "pending" | "passing" | "failing" | null;
  reviewStatus: "none" | "pending" | "changes_requested" | "approved" | null;
  lane: TrailLane;
  lastOrderId: string | null;
  lastOrderStatus: string | null;
  progressPhase: string | null;
  highImpact: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TrailBoard = {
  projectSlug: string;
  run: null;
  columns: Record<TrailLane, TrailWorkerCard[]>;
  totals: Record<TrailLane, number>;
};

export function getTrailBoard(projectSlug: string) {
  return request<TrailBoard>(
    `/trail/board?projectSlug=${encodeURIComponent(projectSlug)}`,
  );
}

export function ensureTrailWorktree(workSessionId: string) {
  return request<{ session: WorkSession; created: boolean }>(
    `/trail/workers/${encodeURIComponent(workSessionId)}/worktree`,
    { method: "POST" },
  );
}

export function removeTrailWorktree(
  workSessionId: string,
  opts?: { force?: boolean },
) {
  const force = opts?.force ? "?force=1" : "";
  return request<{ status: "removed"; session: WorkSession }>(
    `/trail/workers/${encodeURIComponent(workSessionId)}/worktree${force}`,
    { method: "DELETE" },
  );
}

export function createWorkSession(input: {
  projectSlug: string;
  title?: string;
}) {
  return request<WorkSession>("/work-sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function activateWorkSession(id: string) {
  return request<WorkSession>(`/work-sessions/${id}/activate`, {
    method: "POST",
  });
}

export function deleteWorkSession(id: string) {
  return request<{ ok: true; activatedId: string | null }>(
    `/work-sessions/${id}`,
    { method: "DELETE" },
  );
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

export type ModelParam = { id: string; value: string };

export type ModelSelection = {
  id: string;
  params?: ModelParam[];
};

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

export function listAgentBackends() {
  return request<{ backends: AgentBackendStatus[]; default: AgentBackendId }>(
    "/agent/backends",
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

/** Login CLI direto (sem criar pedido na mesa). */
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

