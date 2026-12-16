import { AnimatedMascot, type MascotMood } from "./animated-mascot";
import { headerStatus } from "./agent-activity";
import {
  usePathname,
  useRouter,
  useSearchParams,
} from "@/lib/navigation";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  activateWorkSession,
  applyBuildRecipe,
  applyMethodologyToProject,
  confirmMethodologyImport,
  createCustomMethodology,
  importMethodology,
  listBuildRecipes,
  listMethodologies,
  listMethodologyProposals,
  type BuildDetection,
  type BuildRecipe,
  type MethodologyAsk,
  type MethodologyProposal,
  cancelBuildGoal,
  cancelOrder,
  confirmBuildPlan,
  createBuildGoal,
  copyPattern,
  detectBuildGoal,
  listBuildGoals,
  setProjectStage,
  type BuildGoal,
  type CopyPatternAsk,
  type MesaAsk,
  clearOrdersInbox,
  clearSession,
  answerOrderAsk,
  confirmOrder,
  createOrder,
  createWorkSession,
  ensureWorkSession,
  resetWorkSessionContext,
  deferOrder,
  deleteWorkSession,
  getOrder,
  getOrdersInbox,
  getSettings,
  updateSettings,
  getSession,
  listAgentBackends,
  listAgentModels,
  listOrders,
  listProjects,
  listWorkSessions,
  rejectOrder,
  retryOrder,
  setSessionBranch,
  setSessionModel,
  setSessionProvider,
  startAgentBackendLogin,
  getAgentBackendLogin,
  submitAgentBackendLoginCode,
  cancelAgentBackendLogin,
  undoOrder,
  getOrderChanges,
  refreshOrderChanges,
  getSessionConflicts,
  type AgentBackendId,
  type AgentBackendStatus,
  type ConflictStatus,
  type CursorModelInfo,
  type AppSettings,
  type DeskSession,
  type ModelSelection,
  type Order,
  type OrderInbox,
  type OrderInboxItem,
  type Project,
  type WorkSession,
} from "@/lib/api";
import {
  AgentMarkdown,
  markdownPlainText,
} from "@/components/AgentMarkdown";
import { AuthCodeDialog } from "@/components/AuthCodeDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DecisionDialog } from "@/components/DecisionDialog";
import { EffectLine, effectWithCommitMessage } from "@/components/EffectLine";
import { TelemetryConsentDialog } from "@/components/TelemetryConsentDialog";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import {
  bucketFor,
  groupOrdersByDay,
  intentLabel,
  shortTime,
} from "./ask-labels";
import {
  askContextHref,
  askContextQueryMatches,
  orderContextFromAsk,
  readAskContextQuery,
} from "./ask-context-url";
import {
  canShowNativeDecisionPrompt,
  closeNativeDecisionPrompt,
  showNativeDecisionPrompt,
} from "@/lib/native-decision";
import {
  brandIconClassName,
  modelBrandIconSrc,
  providerIconSrc,
} from "./agent-icons";
import { BranchPicker } from "./branch-picker";
import { formatModelSelectionLabel, ModelPicker } from "./model-picker";
import { ConflictDiffView } from "./conflict-diff-view";
import { OrderDiffView } from "./order-diff-view";
import {
  ProjectFileTabs,
  type ProjectFileTab,
} from "./project-file-tabs";
import { OrderFilesPanel } from "./order-files-panel";
import { ProviderPicker } from "./provider-picker";
import { WorkspaceEmptyState } from "./workspace-empty-state";
import { AccountUsageMenu } from "./account-usage-panel";
import { AgentUsagePanel } from "./agent-usage-ui";
import { GitTerminalPanel } from "./git-terminal-panel";
import { ProjectToolingPanel } from "./project-tooling-panel";
import {
  AgentRunningPanel,
  OrderOutcomeHint,
  StatusPill,
} from "./order-status-ui";
import { HistoryResizeHandle } from "./history-resize-handle";
import { PendingInbox } from "./pending-inbox";
import { BuildView } from "./build-panel";
import { ChatThread } from "./chat-thread";
import {
  readDeskSurface,
  writeDeskSurface,
  type DeskSurface,
} from "./desk-surface";
import { StatusOrb } from "./panel-thinking-orbs";
import { useHistoryWidth } from "./use-history-width";
import {
  FloatingComposer,
  type ComposerAsk,
  type PendingAttachment,
} from "./floating-composer";
import {
  AskDeskSkeleton,
  LoadingLabel,
  SkeletonListRows,
  SkeletonPill,
} from "./loading-ui";

function sourceLabel(source: Order["source"] | undefined): string {
  if (source === "voice") return "voz";
  if (source === "device") return "dispositivo";
  return "texto";
}

/** Plano em uso real nesta sessão — não conta objetivo órfão com passo “rodando” e pedidos já feitos. */
function isBuildGoalInActiveUse(goal: BuildGoal, sessionOrders: Order[]): boolean {
  if (goal.status === "awaiting_plan_confirmation") return true;
  if (goal.status !== "active") return false;
  const byId = new Map(sessionOrders.map((order) => [order.id, order]));
  return goal.steps.some((step) => {
    if (step.status !== "running" && step.status !== "needs_confirmation") {
      return false;
    }
    if (step.orderIds.length === 0) return true;
    return step.orderIds.some((id) => {
      const order = byId.get(id);
      // Pedido ainda não chegou no histórico (advance / continuidade) — conta como vivo.
      if (!order) return true;
      return (
        order.status === "running" ||
        order.status === "needs_confirmation" ||
        order.status === "accepted_stub"
      );
    });
  });
}

const OPEN_PROJECT_TABS_KEY = "desk.openProjectTabs";
const PROJECT_TAB_MEMORY_KEY = "desk.projectTabMemory";

type ProjectTabMemory = {
  workSessionId: string | null;
  orderId: string | null;
  buildOpen: boolean;
  buildFocusId: string | null;
  selectedDiffPath: string | null;
  conflictOpen: boolean;
  conflictPath: string | null;
  selectedProjectFile: string | null;
  openProjectFiles: string[];
  showProjectBootstrap: boolean;
};

function normalizeOpenProjectFiles(
  paths: unknown,
  active: string | null,
): string[] {
  const list = Array.isArray(paths)
    ? paths.filter(
        (item): item is string =>
          typeof item === "string" && Boolean(item.trim()),
      )
    : [];
  const normalized = list.map((item) => item.replace(/\\/g, "/"));
  if (active && !normalized.includes(active)) {
    return [...normalized, active];
  }
  return normalized;
}

function readOpenProjectTabs(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_PROJECT_TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      .map((item) => item.trim());
  } catch {
    return [];
  }
}

function writeOpenProjectTabs(slugs: string[]) {
  try {
    localStorage.setItem(OPEN_PROJECT_TABS_KEY, JSON.stringify(slugs));
  } catch {
    // ignore quota / private mode
  }
}

function readProjectTabMemories(): Record<string, ProjectTabMemory> {
  try {
    const raw = sessionStorage.getItem(PROJECT_TAB_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, ProjectTabMemory>;
  } catch {
    return {};
  }
}

function writeProjectTabMemories(map: Record<string, ProjectTabMemory>) {
  try {
    sessionStorage.setItem(PROJECT_TAB_MEMORY_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode
  }
}

function AskPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contextQueryKey = searchParams.toString();
  const skipUrlSyncRef = useRef(false);
  const loginCancelledByUserRef = useRef(false);
  const [utterance, setUtterance] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<Order[]>([]);
  const [inbox, setInbox] = useState<OrderInbox | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"inbox" | "history">("history");
  const [deskSurface, setDeskSurface] = useState<DeskSurface>(() =>
    typeof window !== "undefined" ? readDeskSurface() : "ask",
  );
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildFocusId, setBuildFocusId] = useState<string | null>(null);
  const [buildGoals, setBuildGoals] = useState<BuildGoal[] | null>(null);
  const [buildRecipes, setBuildRecipes] = useState<BuildRecipe[]>([]);
  const [methodologyProposals, setMethodologyProposals] = useState<
    MethodologyProposal[]
  >([]);
  /** Pergunta skill / custom / Auto antes de montar o plano. */
  const [methodologyPrompt, setMethodologyPrompt] = useState(false);
  /** Usuário escolheu “usar skill”; próximo texto = nome ou URL. */
  const [awaitingSkillRef, setAwaitingSkillRef] = useState(false);
  const awaitingSkillRefFlag = useRef(false);
  /** Objetivo digitado; só vira BuildGoal depois da escolha de metodologia. */
  const [pendingBuild, setPendingBuild] = useState<{
    utterance: string;
    source: "voice" | "text";
  } | null>(null);
  const pendingBuildRef = useRef(pendingBuild);
  pendingBuildRef.current = pendingBuild;
  /** Perguntas/definições do agente — respondidas no composer, etapa a etapa. */
  const [stageAsk, setStageAsk] = useState<{
    orderId: string;
    ask: MesaAsk;
    step: number;
    answers: Record<string, string>;
  } | null>(null);

  function setAwaitingSkill(next: boolean) {
    awaitingSkillRefFlag.current = next;
    setAwaitingSkillRef(next);
  }

  function looksLikeSkillRef(raw: string): boolean {
    const t = raw.trim();
    if (!t) return false;
    if (/^https?:\/\/github\.com\/\S+$/i.test(t)) return true;
    if (/^(auto|sim|nao|não|ok|cancelar)$/i.test(t)) return false;
    // Nome de skill: um token (ex.: builder-brief), sem frase de objetivo.
    return /^[a-z0-9][\w./-]{1,80}$/i.test(t);
  }
  const [buildLoading, setBuildLoading] = useState(false);
  const { widthPx: historyWidthPx, setWidth: setHistoryWidthPx } =
    useHistoryWidth();
  const [filesCollapsed, setFilesCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("desk.filesPanelCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const setFilesPanelCollapsed = (next: boolean) => {
    setFilesCollapsed(next);
    try {
      localStorage.setItem("desk.filesPanelCollapsed", next ? "1" : "0");
    } catch {
      // ignore
    }
  };
  const [session, setSession] = useState<DeskSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [deskBooting, setDeskBooting] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [openProjectTabs, setOpenProjectTabs] = useState<string[]>(() =>
    typeof window !== "undefined" ? readOpenProjectTabs() : [],
  );
  const projectTabMemoryRef = useRef<Record<string, ProjectTabMemory>>(
    typeof window !== "undefined" ? readProjectTabMemories() : {},
  );
  const [showProjectBootstrap, setShowProjectBootstrap] = useState(false);
  const [selectedDiffPath, setSelectedDiffPath] = useState<string | null>(null);
  /** Invalida lista/diff após save manual na mesa. */
  const [filesRefreshKey, setFilesRefreshKey] = useState(0);
  const [conflictView, setConflictView] = useState<{
    open: boolean;
    path: string | null;
  }>({ open: false, path: null });
  const [conflictStatus, setConflictStatus] = useState<ConflictStatus | null>(
    null,
  );
  const [openProjectFiles, setOpenProjectFiles] = useState<ProjectFileTab[]>(
    [],
  );
  const [selectedProjectFile, setSelectedProjectFile] = useState<string | null>(
    null,
  );
  const [workSessions, setWorkSessions] = useState<WorkSession[]>([]);
  const [confirmProjectSlug, setConfirmProjectSlug] = useState("");
  const [confirmCommitMessage, setConfirmCommitMessage] = useState("");
  const [decisionDialogOpen, setDecisionDialogOpen] = useState(false);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const decisionPromptOrderIdRef = useRef<string | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [appSettingsLoaded, setAppSettingsLoaded] = useState(false);
  const [namingSession, setNamingSession] = useState(false);
  const [sessionToRemove, setSessionToRemove] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [loginAuthPrompt, setLoginAuthPrompt] = useState<{
    id: AgentBackendId;
    label: string;
  } | null>(null);
  const [authCode, setAuthCode] = useState("");
  const [authCodeBusy, setAuthCodeBusy] = useState(false);
  const [authCodeError, setAuthCodeError] = useState<string | null>(null);
  const [newSessionTitle, setNewSessionTitle] = useState("");
  const [agentModels, setAgentModels] = useState<CursorModelInfo[]>([]);
  const [modelSelection, setModelSelection] = useState<ModelSelection | null>(
    null,
  );
  const [agentBackends, setAgentBackends] = useState<AgentBackendStatus[]>([]);
  const [agentBackendsRefreshing, setAgentBackendsRefreshing] = useState(false);
  const agentBackendsRefreshRef = useRef<Promise<void> | null>(null);
  const [agentProvider, setAgentProvider] = useState<AgentBackendId | null>(
    null,
  );
  const [defaultAgentProvider, setDefaultAgentProvider] =
    useState<AgentBackendId>("cursor");
  const [summaryCopied, setSummaryCopied] = useState(false);
  const queueScrollRef = useRef<HTMLDivElement | null>(null);
  const newSessionInputRef = useRef<HTMLInputElement | null>(null);
  const summaryCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  async function refreshInbox() {
    try {
      setInbox(await getOrdersInbox());
    } catch {
      // inbox é auxiliar
    }
  }

  async function refreshBuildGoals(projectSlug?: string | null) {
    const slug = projectSlug ?? session?.activeProjectSlug ?? null;
    if (!slug) {
      setBuildGoals(null);
      return;
    }
    setBuildLoading(true);
    try {
      setBuildGoals(await listBuildGoals(slug));
    } catch {
      // painel auxiliar
    } finally {
      setBuildLoading(false);
    }
  }

  /** Em execução > atenção > fallback (ex.: solicitação lembrada da aba). */
  function pickAutoFocusOrder(
    queue: Order[],
    fallback: Order | null = null,
  ): Order | null {
    return (
      queue.find((item) => bucketFor(item) === "running") ??
      queue.find((item) => bucketFor(item) === "attention") ??
      fallback
    );
  }

  async function refreshHistory(scopeOverride?: {
    projectSlug?: string;
    workSessionId?: string;
  }): Promise<Order[]> {
    // Na mesa (abas), a sessão ativa manda; URL só como fallback.
    const scope =
      scopeOverride ??
      (session?.active
        ? {
            ...(session.activeProjectSlug
              ? { projectSlug: session.activeProjectSlug }
              : {}),
            ...(session.activeWorkSessionId
              ? { workSessionId: session.activeWorkSessionId }
              : {}),
          }
        : orderContextFromAsk(searchParams, session));
    setHistoryLoading(true);
    try {
      const items = await listOrders(
        Object.keys(scope).length > 0 ? scope : undefined,
      );
      const sliced = items.slice(0, 80);
      setHistory(sliced);
      // Mantém a solicitação focada alinhado à lista (evita badge “Sem execução” stale).
      setOrder((current) => {
        if (!current) return current;
        const fresh = sliced.find((item) => item.id === current.id);
        if (!fresh) return current;
        if (fresh.updatedAt < current.updatedAt) return current;
        return fresh;
      });
      void refreshInbox();
      return sliced;
    } catch {
      // histórico é auxiliar
      return [];
    } finally {
      setHistoryLoading(false);
    }
  }

  async function onInboxDefer(item: OrderInboxItem) {
    setBusy(true);
    setError(null);
    try {
      const updated = await deferOrder(item.id, {
        minutes: 60,
        reason: "Adiado pela inbox",
      });
      if (order?.id === updated.id) setOrder(updated);
      void refreshHistory();
      void refreshInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao adiar");
    } finally {
      setBusy(false);
    }
  }

  async function onInboxReject(item: OrderInboxItem) {
    setBusy(true);
    setError(null);
    try {
      const updated = await rejectOrder(item.id);
      if (order?.id === updated.id) setOrder(updated);
      void refreshHistory();
      void refreshInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao recusar");
    } finally {
      setBusy(false);
    }
  }

  async function onInboxRetry(item: OrderInboxItem) {
    setBusy(true);
    setError(null);
    try {
      const created = await retryOrder(item.id);
      setOrder(created);
      if (created.projectSlug) {
        void refreshWorkSessions(created.projectSlug);
        void refreshBuildGoals(created.projectSlug);
      } else {
        void refreshBuildGoals(sessionsProjectSlug);
      }
      void refreshHistory();
      void refreshInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao tentar de novo");
    } finally {
      setBusy(false);
    }
  }

  async function onClearInbox() {
    const total = inbox?.total ?? 0;
    if (total <= 0 || busy) return;
    const ok = window.confirm(
      `Limpar a inbox (${total} ${total === 1 ? "item" : "itens"})?\n\nConfirmações pendentes serão recusadas e falhas dispensadas — nada será executado.`,
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await clearOrdersInbox();
      if (
        order &&
        (order.status === "needs_confirmation" ||
          order.status === "failed" ||
          order.status === "error")
      ) {
        setOrder(null);
      }
      void refreshHistory();
      void refreshInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao limpar a inbox");
    } finally {
      setBusy(false);
    }
  }

  /** Foca uma solicitação; se for passo do plano e Construir estiver aberto, mantém a árvore. */
  function focusOrder(item: Order) {
    const goalId = item.buildStepRef?.goalId;
    if (buildOpenRef.current && goalId) {
      setBuildFocusId(goalId);
    }
    setOrder(item);
  }

  function onInboxConfirm(item: OrderInboxItem) {
    focusOrder(item);
    setSidebarTab("history");
    setConfirmProjectSlug(
      item.projectSlug || session?.activeProjectSlug || "",
    );
    void reopenDecisionPromptFor(item);
  }

  async function reopenDecisionPromptFor(current: Order) {
    const useNative =
      canShowNativeDecisionPrompt() &&
      (appSettings?.nativeDecisionPopup ?? true);
    if (!useNative) {
      setDecisionDialogOpen(true);
      return;
    }
    setDecisionDialogOpen(false);
    decisionPromptOrderIdRef.current = current.id;
    const result = await openNativeDecisionForOrder(current);
    await applyNativeDecisionResult(result, current);
  }

  async function refreshSession() {
    try {
      setSession(await getSession());
    } catch {
      // sessão é auxiliar
    }
  }

  async function refreshWorkSessions(projectSlug: string | null | undefined) {
    if (!projectSlug) {
      setWorkSessions([]);
      return;
    }
    try {
      setWorkSessions(await listWorkSessions(projectSlug));
    } catch {
      setWorkSessions([]);
    }
  }

  async function refreshAgentBackends(opts?: { fresh?: boolean }) {
    if (agentBackendsRefreshRef.current) {
      return agentBackendsRefreshRef.current;
    }
    const run = (async () => {
      setAgentBackendsRefreshing(true);
      try {
        const payload = await listAgentBackends({
          fresh: opts?.fresh ?? true,
        });
        setAgentBackends(payload.backends);
        setDefaultAgentProvider(payload.default);
      } catch {
        // Mantém a lista anterior se a re-sonda falhar (não apaga o seletor).
      } finally {
        setAgentBackendsRefreshing(false);
        agentBackendsRefreshRef.current = null;
      }
    })();
    agentBackendsRefreshRef.current = run;
    return run;
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.all([
        refreshSession(),
        listProjects()
          .then(setProjects)
          .catch(() => setProjects([])),
        refreshAgentBackends(),
      ]);
      if (!cancelled) setDeskBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const previousOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextId = order?.id ?? null;
    if (previousOrderIdRef.current !== nextId) {
      previousOrderIdRef.current = nextId;
      setSelectedDiffPath(null);
    }
  }, [order?.id]);

  const sessionsProjectSlugForConflicts = session?.activeProjectSlug ?? null;
  useEffect(() => {
    if (!sessionsProjectSlugForConflicts) {
      setConflictStatus(null);
      setConflictView({ open: false, path: null });
      return;
    }
    let cancelled = false;
    async function pollConflicts() {
      try {
        const next = await getSessionConflicts();
        if (cancelled) return;
        setConflictStatus(next);
      } catch {
        if (!cancelled) setConflictStatus(null);
      }
    }
    void pollConflicts();
    const timer = window.setInterval(() => void pollConflicts(), 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionsProjectSlugForConflicts]);

  useEffect(() => {
    let cancelled = false;
    void getSettings()
      .then((next) => {
        if (!cancelled) setAppSettings(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setAppSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    setModelSelection(session.modelSelection ?? null);
  }, [session?.modelSelection, session]);

  useEffect(() => {
    if (session?.agentProvider) {
      setAgentProvider(session.agentProvider);
      return;
    }
    if (session && session.agentProvider === null) {
      setAgentProvider(defaultAgentProvider);
    }
  }, [session?.agentProvider, session, defaultAgentProvider]);

  // Abas de projeto: ativa sempre entra na faixa; remove slugs órfãos.
  useEffect(() => {
    const active = session?.activeProjectSlug?.trim() || null;
    const known = new Set(projects.map((project) => project.slug));
    setOpenProjectTabs((prev) => {
      let next = prev.filter((slug) => known.size === 0 || known.has(slug));
      if (active && !next.includes(active)) {
        next = [...next, active];
      }
      if (
        next.length === prev.length &&
        next.every((slug, i) => slug === prev[i])
      ) {
        return prev;
      }
      writeOpenProjectTabs(next);
      return next;
    });
  }, [session?.activeProjectSlug, projects]);

  useEffect(() => {
    void refreshHistory();
  }, [
    contextQueryKey,
    session?.activeProjectSlug,
    session?.activeWorkSessionId,
  ]);

  useEffect(() => {
    const { projeto, sessao } = readAskContextQuery(searchParams);
    if (!projeto && !sessao) return;

    let cancelled = false;
    (async () => {
      skipUrlSyncRef.current = true;
      try {
        const desk = await getSession();
        if (sessao) {
          if (
            desk.activeWorkSessionId === sessao &&
            desk.active &&
            (!projeto || desk.activeProjectSlug === projeto)
          ) {
            if (!cancelled) setSession(desk);
            return;
          }
          const ws = await activateWorkSession(sessao);
          if (projeto && ws.projectSlug !== projeto && !cancelled) {
            setError("A sessão da URL não pertence a esse projeto.");
          }
        } else if (projeto) {
          if (
            desk.active &&
            desk.activeProjectSlug === projeto &&
            desk.activeWorkSessionId
          ) {
            if (!cancelled) setSession(desk);
            return;
          }
          const list = await listWorkSessions(projeto);
          if (list.length > 0) {
            await activateWorkSession(list[list.length - 1]!.id);
          } else {
            // ensure no servidor evita corrida (Strict Mode / hydrate duplo)
            await ensureWorkSession(projeto);
          }
        }
        if (!cancelled) {
          const next = await getSession();
          setSession(next);
          void refreshWorkSessions(next.activeProjectSlug ?? projeto);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Contexto da URL inválido",
          );
        }
      } finally {
        skipUrlSyncRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [contextQueryKey, searchParams]);

  useEffect(() => {
    if (skipUrlSyncRef.current) return;

    const { projeto: qProjeto, sessao: qSessao } =
      readAskContextQuery(searchParams);
    const hasQuery = Boolean(qProjeto || qSessao);

    if (
      !session?.active ||
      !session.activeProjectSlug ||
      !session.activeWorkSessionId
    ) {
      if (hasQuery) {
        router.replace(pathname, { scroll: false });
      }
      return;
    }

    if (
      askContextQueryMatches(
        searchParams,
        session.activeProjectSlug,
        session.activeWorkSessionId,
      )
    ) {
      return;
    }

    router.replace(
      askContextHref(
        pathname,
        session.activeProjectSlug,
        session.activeWorkSessionId,
      ),
      { scroll: false },
    );
  }, [
    session?.active,
    session?.activeProjectSlug,
    session?.activeWorkSessionId,
    pathname,
    router,
    searchParams,
    contextQueryKey,
  ]);

  useEffect(() => {
    if (!order || order.status !== "needs_confirmation" || order.userAsk) {
      setConfirmProjectSlug("");
      setConfirmCommitMessage("");
      setDecisionDialogOpen(false);
      if (decisionPromptOrderIdRef.current) {
        decisionPromptOrderIdRef.current = null;
        void closeNativeDecisionPrompt();
      }
      return;
    }
    setConfirmProjectSlug(
      order.projectSlug ??
        session?.activeProjectSlug ??
        projects[0]?.slug ??
        "",
    );
    setConfirmCommitMessage(order.commitMessage ?? "");
  }, [order, session?.activeProjectSlug, projects]);

  useEffect(() => {
    if (!order || order.status !== "needs_confirmation" || order.userAsk) return;
    if (!appSettingsLoaded) return;
    // No Chat a decisão fica inline no fio — sem popup/dialog automático.
    if (deskSurface === "chat") {
      setDecisionDialogOpen(false);
      return;
    }
    if (decisionPromptOrderIdRef.current === order.id) return;
    const orderId = order.id;
    decisionPromptOrderIdRef.current = orderId;

    const allowPopup = appSettings?.nativeDecisionPopup ?? true;
    if (!allowPopup) {
      // Popup automático desabilitado: mantém decisão apenas no card inline da mesa.
      setDecisionDialogOpen(false);
      return;
    }

    void (async () => {
      const useNative = canShowNativeDecisionPrompt() && allowPopup;
      if (!useNative) {
        setDecisionDialogOpen(true);
        return;
      }
      setDecisionDialogOpen(false);
      const result = await openNativeDecisionForOrder(order);
      if (decisionPromptOrderIdRef.current !== orderId) return;
      await applyNativeDecisionResult(result, order);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    order?.id,
    order?.status,
    order?.userAsk,
    deskSurface,
    appSettingsLoaded,
    appSettings?.nativeDecisionPopup,
  ]);

  /** Só auto-foca o filho uma vez, após ver a falha no poll — não trava clique na solicitação/sessão falhos. */
  const pendingFailoverFocusRef = useRef<string | null>(null);

  // Poll enquanto a solicitação está em voo — inclusive accepted_stub/processing,
  // senão a UI fica em “Sem execução” até um reload.
  // No Chat, prioriza a Order `running` da sessão (stream na bolha).
  const chatRunningId =
    deskSurface === "chat"
      ? (history.find((item) => {
          const fromUrl = readAskContextQuery(searchParams);
          const workSessionId = session?.active
            ? (session.activeWorkSessionId ?? undefined)
            : (fromUrl.sessao ?? session?.activeWorkSessionId ?? undefined);
          if (
            workSessionId &&
            item.workSessionId &&
            item.workSessionId !== workSessionId
          ) {
            return false;
          }
          return item.status === "running";
        })?.id ?? null)
      : null;

  useEffect(() => {
    const pollTarget =
      (chatRunningId
        ? history.find((item) => item.id === chatRunningId)
        : null) ?? order;
    if (!pollTarget) return;
    const orderId = pollTarget.id;
    const inFlight =
      pollTarget.status === "running" ||
      pollTarget.status === "accepted_stub" ||
      pollTarget.executionState === "processing" ||
      pollTarget.executionState === "retrying";
    if (!inFlight) return;

    let cancelled = false;
    const applyNext = (next: Order) => {
      if (cancelled) return;
      setOrder((prev) => (prev?.id === orderId ? next : prev));
      setHistory((prev) => {
        const index = prev.findIndex((item) => item.id === orderId);
        if (index < 0) return [next, ...prev].slice(0, 80);
        const current = prev[index]!;
        if (
          current.status === next.status &&
          current.updatedAt === next.updatedAt &&
          current.executionState === next.executionState &&
          current.agentProgress?.eventCount ===
            next.agentProgress?.eventCount &&
          current.agentProgress?.assistantText ===
            next.agentProgress?.assistantText
        ) {
          return prev;
        }
        const copy = [...prev];
        copy[index] = next;
        return copy;
      });
      if (
        next.status === "done" ||
        next.status === "failed" ||
        next.status === "cancelled"
      ) {
        void refreshHistory();
        if (next.status === "failed") {
          pendingFailoverFocusRef.current = next.id;
          void refreshSession();
        }
      }
    };

    const tick = () => {
      void getOrder(orderId)
        .then(applyNext)
        .catch(() => undefined);
    };
    tick();
    // Chat + running: poll mais rápido para o stream de assistantText.
    const intervalMs =
      deskSurface === "chat" && pollTarget.status === "running" ? 400 : 1500;
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // Só reinicia o poll ao mudar de solicitação / fase em voo — não a cada progress tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    order?.id,
    order?.status,
    chatRunningId,
    deskSurface,
    order?.executionState === "processing" ||
      order?.executionState === "retrying",
  ]);

  // Filho de failover: foca uma vez quando aparecer no histórico.
  useEffect(() => {
    const parentId = pendingFailoverFocusRef.current;
    if (!parentId) return;
    const child = history.find(
      (item) =>
        item.retriedFromOrderId === parentId &&
        (item.quotaFailover ||
          item.status === "running" ||
          item.status === "accepted_stub"),
    );
    if (!child) return;
    pendingFailoverFocusRef.current = null;
    focusOrder(child);
    void refreshSession();
  }, [history]);

  useEffect(() => {
    const root = queueScrollRef.current;
    if (!root) return;
    root.scrollTop = 0;
  }, [history.length]);

  const sessionsProjectSlug = session?.activeProjectSlug ?? null;

  // Mantém o “lugar” de cada aba (solicitação, sessão, views) ao trocar de projeto.
  useEffect(() => {
    const slug = sessionsProjectSlug;
    if (!slug) return;
    const memory: ProjectTabMemory = {
      workSessionId: session?.activeWorkSessionId ?? null,
      orderId: order?.id ?? null,
      buildOpen,
      buildFocusId,
      selectedDiffPath,
      conflictOpen: conflictView.open,
      conflictPath: conflictView.path,
      selectedProjectFile,
      openProjectFiles: openProjectFiles.map((tab) => tab.path),
      showProjectBootstrap,
    };
    projectTabMemoryRef.current = {
      ...projectTabMemoryRef.current,
      [slug]: memory,
    };
    writeProjectTabMemories(projectTabMemoryRef.current);
  }, [
    sessionsProjectSlug,
    session?.activeWorkSessionId,
    order?.id,
    buildOpen,
    buildFocusId,
    selectedDiffPath,
    conflictView.open,
    conflictView.path,
    selectedProjectFile,
    openProjectFiles,
    showProjectBootstrap,
  ]);

  useEffect(() => {
    void refreshWorkSessions(sessionsProjectSlug);
  }, [sessionsProjectSlug]);

  useEffect(() => {
    setBuildGoals(null);
    void refreshBuildGoals(sessionsProjectSlug);
  }, [sessionsProjectSlug]);

  useEffect(() => {
    if (!buildOpen || buildRecipes.length > 0) return;
    listBuildRecipes()
      .then(setBuildRecipes)
      .catch(() => undefined);
  }, [buildOpen, buildRecipes.length]);

  async function refreshMethodologies() {
    try {
      const proposals = await listMethodologyProposals();
      setMethodologyProposals(proposals);
      // Mantém o catálogo aquecido (skills locais) mesmo sem painel de lista.
      void listMethodologies();
    } catch {
      // API antiga sem endpoints de metodologia
    }
  }

  useEffect(() => {
    if (!buildOpen) return;
    void refreshMethodologies();
  }, [buildOpen]);

  const focusedOrderId = order?.id ?? null;
  const lastFocusedOrderIdRef = useRef(focusedOrderId);
  const buildOpenRef = useRef(buildOpen);
  buildOpenRef.current = buildOpen;
  const buildFocusIdRef = useRef(buildFocusId);
  buildFocusIdRef.current = buildFocusId;
  /**
   * Troca de solicitação (continuidade, advance, autofoco) NÃO fecha o Construir.
   * Só sai por ação explícita (FAB, “ver solicitação”, nova sessão, etc.).
   */
  const keepBuildOnOrderFocusRef = useRef(false);
  useEffect(() => {
    if (focusedOrderId && focusedOrderId !== lastFocusedOrderIdRef.current) {
      keepBuildOnOrderFocusRef.current = false;
      // Mantém o plano focado se a solicitação nova for de um passo do build.
      const goalId = order?.buildStepRef?.goalId;
      if (buildOpenRef.current && goalId) {
        setBuildFocusId(goalId);
      }
      // Diff é por solicitação; abas de arquivo do projeto permanecem.
      setSelectedDiffPath(null);
    }
    lastFocusedOrderIdRef.current = focusedOrderId;
  }, [focusedOrderId, order?.buildStepRef?.goalId]);

  const hasRunningBuildGoal = (buildGoals ?? []).some(
    (goal) => goal.status === "active",
  );
  useEffect(() => {
    if (!hasRunningBuildGoal || !sessionsProjectSlug) return;
    const timer = window.setInterval(() => {
      void refreshBuildGoals(sessionsProjectSlug);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasRunningBuildGoal, sessionsProjectSlug]);

  /** Carrega perguntas do passo/solicitação atual para o composer. */
  useEffect(() => {
    let cancelled = false;
    async function loadStageAsk(orderId: string) {
      try {
        const next = await getOrder(orderId);
        if (cancelled) return;
        if (
          next.status === "needs_confirmation" &&
          next.userAsk &&
          next.userAsk.items.length > 0
        ) {
          setStageAsk((prev) =>
            prev?.orderId === next.id
              ? prev
              : {
                  orderId: next.id,
                  ask: next.userAsk!,
                  step: 0,
                  answers: {},
                },
          );
          return;
        }
        setStageAsk((prev) => (prev?.orderId === orderId ? null : prev));
      } catch {
        if (!cancelled) {
          setStageAsk((prev) => (prev?.orderId === orderId ? null : prev));
        }
      }
    }

    if (buildOpen) {
      const goal =
        (buildGoals ?? []).find((g) => g.id === buildFocusId) ??
        (buildGoals ?? []).find(
          (g) => g.status === "active" || g.status === "awaiting_plan_confirmation",
        ) ??
        null;
      const waiting = goal?.steps.find((s) => s.status === "needs_confirmation");
      const orderId = waiting?.orderIds.at(-1) ?? null;
      if (orderId) {
        void loadStageAsk(orderId);
        return () => {
          cancelled = true;
        };
      }
    }

    if (
      !buildOpen &&
      order?.status === "needs_confirmation" &&
      order.userAsk &&
      order.userAsk.items.length > 0
    ) {
      setStageAsk((prev) =>
        prev?.orderId === order.id
          ? prev
          : {
              orderId: order.id,
              ask: order.userAsk!,
              step: 0,
              answers: {},
            },
      );
      return;
    }

    if (!buildOpen) {
      setStageAsk((prev) => {
        if (!prev) return null;
        if (order?.id === prev.orderId && order.userAsk) return prev;
        return null;
      });
    }
    return () => {
      cancelled = true;
    };
  }, [buildOpen, buildGoals, buildFocusId, order?.id, order?.status, order?.userAsk]);

  async function submitBuildGoal(utterance: string, source: "voice" | "text") {
    const scope = orderContextFromAsk(searchParams, session);
    const goal = await createBuildGoal({
      utterance,
      source,
      projectSlug: scope.projectSlug ?? null,
      workSessionId: scope.workSessionId ?? null,
    });
    setBuildGoals((prev) => [goal, ...(prev ?? []).filter((g) => g.id !== goal.id)]);
    setBuildFocusId(goal.id);
    setBuildOpen(true);
    setUtterance("");
  }

  /** Porta a solicitação guardada a um plano — só depois de Auto / Custom / skill confirmada. */
  async function flushPendingBuild() {
    const next = pendingBuildRef.current;
    if (!next) return;
    pendingBuildRef.current = null;
    setPendingBuild(null);
    setMethodologyPrompt(false);
    setAwaitingSkill(false);
    await submitBuildGoal(next.utterance, next.source);
  }

  function holdBuildForMethodology(
    utterance: string,
    source: "voice" | "text",
  ) {
    const next = { utterance, source };
    pendingBuildRef.current = next;
    setPendingBuild(next);
    setMethodologyPrompt(true);
    setAwaitingSkill(false);
    setBuildFocusId(null);
    setBuildOpen(true);
    setUtterance("");
  }

  function dismissPendingBuild() {
    pendingBuildRef.current = null;
    setPendingBuild(null);
    setMethodologyPrompt(false);
    setAwaitingSkill(false);
  }

  async function submitCopyPattern(
    _utterance: string,
    source: "voice" | "text",
    ask: CopyPatternAsk,
  ) {
    const scope = orderContextFromAsk(searchParams, session);
    const created = await copyPattern({
      ...ask,
      source,
      workSessionId: scope.workSessionId ?? null,
    });
    setOrder(created);
    setBuildOpen(false);
    setSidebarTab("history");
    if (created.projectSlug) {
      void refreshWorkSessions(created.projectSlug);
    }
    void refreshHistory();
    setUtterance("");
  }

  async function submitRecipe(
    utterance: string,
    source: "voice" | "text",
    recipe: NonNullable<BuildDetection["recipe"]>,
  ) {
    if (!recipe.recipeId) {
      setBuildOpen(true);
      setError(
        `Não achei a receita “${recipe.query}”.` +
          (recipe.suggestions.length
            ? ` Parecidas: ${recipe.suggestions.join(", ")}.`
            : ""),
      );
      return;
    }
    const scope = orderContextFromAsk(searchParams, session);
    const projectSlug = recipe.projectSlug ?? scope.projectSlug ?? null;
    const goal = await applyBuildRecipe(recipe.recipeId, {
      utterance,
      source,
      projectSlug,
      workSessionId:
        projectSlug === (scope.projectSlug ?? null)
          ? (scope.workSessionId ?? null)
          : null,
    });
    if (goal.projectSlug === sessionsProjectSlug) {
      setBuildGoals((prev) => [goal, ...(prev ?? []).filter((g) => g.id !== goal.id)]);
    } else {
      await onSelectProject(goal.projectSlug);
    }
    setBuildFocusId(goal.id);
    setBuildOpen(true);
    setUtterance("");
  }

  async function onApplyRecipe(recipeId: string) {
    setBusy(true);
    setError(null);
    try {
      await submitRecipe(`Receita ${recipeId}`, "text", {
        query: recipeId,
        recipeId,
        projectSlug: null,
        suggestions: [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao aplicar a receita");
    } finally {
      setBusy(false);
    }
  }

  async function onImportSkill(
    ref: string,
    source?: "local" | "github",
  ) {
    const projectSlug = sessionsProjectSlug;
    if (!projectSlug) {
      setError("Selecione um projeto antes de importar a skill.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const looksGithub = /^https?:\/\/github\.com\//i.test(ref);
      await importMethodology({
        source: source ?? (looksGithub ? "github" : "local"),
        ref,
        projectSlug,
      });
      // Mantém o gate aberto até confirmar a proposta; aí sim monta o plano.
      setAwaitingSkill(false);
      setMethodologyPrompt(true);
      await refreshMethodologies();
      setUtterance("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao importar skill");
      // Continua pedindo a skill; não transforma o nome em novo objetivo.
      setAwaitingSkill(true);
      setMethodologyPrompt(true);
    } finally {
      setBusy(false);
    }
  }

  async function submitMethodologyAsk(ask: MethodologyAsk) {
    setBuildOpen(true);
    if (ask.kind === "prompt_choice") {
      setMethodologyPrompt(true);
      setAwaitingSkill(false);
      setUtterance("");
      return;
    }
    if (ask.kind === "import_skill") {
      await onImportSkill(ask.ref, ask.source);
      return;
    }
    if (ask.kind === "create_custom") {
      await onCreateCustomMethodology(ask.label, "auto");
      setUtterance("");
      await flushPendingBuild();
      return;
    }
    if (ask.kind === "use_auto") {
      await onApplyMethodology("auto");
      setUtterance("");
      await flushPendingBuild();
    }
  }

  function onAskSkill() {
    setMethodologyPrompt(true);
    setAwaitingSkill(true);
    setUtterance("");
  }

  const methodologyComposerAsk: ComposerAsk | null = (() => {
    const proposal = methodologyProposals[0];
    if (proposal) {
      return {
        message: `Importar a skill “${proposal.label}” (${proposal.stages.length} etapas)? Nada aplica até você confirmar.`,
        hints: ["Confirmar importação", "Cancelar"],
      };
    }
    if (awaitingSkillRef) {
      return {
        message:
          "Qual o nome da skill (se já estiver instalada) ou o link do GitHub?",
        hints: ["Cancelar"],
      };
    }
    if (pendingBuild || methodologyPrompt) {
      const goalHint = pendingBuild?.utterance
        ? ` para “${pendingBuild.utterance.length > 72 ? `${pendingBuild.utterance.slice(0, 72)}…` : pendingBuild.utterance}”`
        : "";
      return {
        message: `Antes de montar o plano${goalHint}: quer usar uma skill, criar suas próprias etapas, ou continuar com o Auto?`,
        hints: [
          "Usar uma skill",
          "Criar minhas próprias etapas",
          "Continuar com o Auto",
          ...(pendingBuild ? ["Cancelar solicitação"] : []),
        ],
      };
    }
    return null;
  })();

  const stageComposerAsk: ComposerAsk | null = (() => {
    if (!stageAsk) return null;
    const item = stageAsk.ask.items[stageAsk.step];
    if (!item) return null;
    const total = stageAsk.ask.items.length;
    const kindLabel =
      stageAsk.ask.kind === "gate"
        ? "Portão"
        : stageAsk.ask.kind === "definitions"
          ? "Definição"
          : "Pergunta";
    const lines = [
      `${kindLabel} ${stageAsk.step + 1} de ${total} · ${stageAsk.ask.title}`,
      item.prompt,
    ];
    if (stageAsk.step === 0 && stageAsk.ask.summary) {
      lines.splice(1, 0, stageAsk.ask.summary);
    }
    return {
      message: lines.join("\n\n"),
      hints: (item.options ?? []).map((opt) =>
        opt.recommended ? `${opt.label} · recomendado` : opt.label,
      ),
    };
  })();

  const planConfirmGoal =
    buildOpen && !pendingBuild
      ? ((buildGoals ?? []).find((g) => g.id === buildFocusId) ??
          (buildGoals ?? []).find(
            (g) => g.status === "awaiting_plan_confirmation",
          ) ??
          null)
      : null;

  const planConfirmComposerAsk: ComposerAsk | null = (() => {
    if (
      methodologyComposerAsk ||
      stageComposerAsk ||
      !planConfirmGoal ||
      planConfirmGoal.status !== "awaiting_plan_confirmation"
    ) {
      return null;
    }
    const n = planConfirmGoal.steps.length;
    return {
      message: [
        `Confirmar plano · ${planConfirmGoal.title}`,
        `Revise as etapas acima. Não vou fazer commit nem push. Nada roda até você confirmar (${n} ${n === 1 ? "passo" : "passos"}).`,
      ].join("\n\n"),
      hints: ["Confirmar plano", "Solicitação avulsa", "Cancelar"],
    };
  })();

  const deskComposerAsk =
    methodologyComposerAsk ?? stageComposerAsk ?? planConfirmComposerAsk;

  function onDeskAskHint(hint: string) {
    const lower = hint.toLowerCase();
    if (methodologyComposerAsk) {
      if (lower.startsWith("usar")) {
        onAskSkill();
        return;
      }
      if (lower.includes("próprias") || lower.includes("proprias")) {
        void onChooseCustomMethodology("Meu método", "auto");
        return;
      }
      if (lower.includes("auto")) {
        void onChooseAutoMethodology();
        return;
      }
      if (lower.startsWith("confirmar") && methodologyProposals[0]) {
        void onConfirmMethodologyImport(methodologyProposals[0].id);
        return;
      }
      if (lower === "cancelar" && awaitingSkillRefFlag.current) {
        setAwaitingSkill(false);
        setUtterance("");
        return;
      }
      if (lower.startsWith("cancelar")) {
        dismissPendingBuild();
        return;
      }
      setUtterance(hint);
      return;
    }
    if (stageAsk) {
      setUtterance(hint.replace(/\s*·\s*recomendado\s*$/i, "").trim());
      return;
    }
    if (
      planConfirmGoal &&
      planConfirmGoal.status === "awaiting_plan_confirmation"
    ) {
      if (lower.startsWith("confirmar")) {
        void onBuildConfirm(planConfirmGoal);
        return;
      }
      if (lower.includes("avulso")) {
        void onBuildSendAsOrder(planConfirmGoal);
        return;
      }
      if (lower.startsWith("cancelar")) {
        void onBuildCancel(planConfirmGoal);
        return;
      }
    }
    setUtterance(hint);
  }

  async function onConfirmMethodologyImport(id: string) {
    setBusy(true);
    setError(null);
    try {
      await confirmMethodologyImport(id, {
        applyToProjectSlug: sessionsProjectSlug,
      });
      setAwaitingSkill(false);
      await refreshMethodologies();
      void listProjects()
        .then(setProjects)
        .catch(() => undefined);
      await flushPendingBuild();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao confirmar importação",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onCreateCustomMethodology(label: string, fromId?: string) {
    setBusy(true);
    setError(null);
    try {
      const created = await createCustomMethodology({ label, fromId });
      if (sessionsProjectSlug) {
        await applyMethodologyToProject(created.id, {
          projectSlug: sessionsProjectSlug,
          confirm: true,
        });
        void listProjects()
          .then(setProjects)
          .catch(() => undefined);
      }
      await refreshMethodologies();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar Custom");
    } finally {
      setBusy(false);
    }
  }

  async function onApplyMethodology(methodologyId: string) {
    if (!sessionsProjectSlug) {
      setError("Selecione um projeto para aplicar a metodologia.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await applyMethodologyToProject(methodologyId, {
        projectSlug: sessionsProjectSlug,
        confirm: true,
      });
      if (result.needsConfirmation && result.message) {
        setError(result.message);
      }
      void listProjects()
        .then(setProjects)
        .catch(() => undefined);
      await refreshMethodologies();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao aplicar metodologia",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onChooseCustomMethodology(label: string, fromId?: string) {
    await onCreateCustomMethodology(label, fromId);
    await flushPendingBuild();
  }

  async function onChooseAutoMethodology() {
    await onApplyMethodology("auto");
    await flushPendingBuild();
  }

  async function onBuildConfirm(goal: BuildGoal) {
    setBusy(true);
    setError(null);
    try {
      const updated = await confirmBuildPlan(goal.id);
      setBuildGoals((prev) =>
        (prev ?? []).map((g) => (g.id === updated.id ? updated : g)),
      );
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar o plano");
    } finally {
      setBusy(false);
    }
  }

  async function onBuildCancel(goal: BuildGoal) {
    setBusy(true);
    setError(null);
    try {
      const updated = await cancelBuildGoal(goal.id);
      setBuildGoals((prev) =>
        (prev ?? []).map((g) => (g.id === updated.id ? updated : g)),
      );
      if (buildFocusId === updated.id) {
        setBuildFocusId(null);
      }
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao cancelar o objetivo");
    } finally {
      setBusy(false);
    }
  }

  async function onBuildCancelAll() {
    const open = (buildGoals ?? []).filter(
      (g) =>
        g.status === "active" || g.status === "awaiting_plan_confirmation",
    );
    if (open.length === 0) return;
    const ok = window.confirm(
      open.length === 1
        ? `Cancelar o plano “${open[0]!.title}”?\n\nSolicitações em execução desse objetivo serão interrompidas.`
        : `Cancelar todos os ${open.length} planos abertos?\n\nSolicitações em execução desses objetivos serão interrompidas.`,
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const updatedList: BuildGoal[] = [];
      for (const goal of open) {
        updatedList.push(await cancelBuildGoal(goal.id));
      }
      const byId = new Map(updatedList.map((g) => [g.id, g]));
      setBuildGoals((prev) =>
        (prev ?? []).map((g) => byId.get(g.id) ?? g),
      );
      setBuildFocusId(null);
      void refreshHistory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao cancelar os planos",
      );
      void refreshBuildGoals(sessionsProjectSlug);
    } finally {
      setBusy(false);
    }
  }

  async function onBuildSendAsOrder(goal: BuildGoal) {
    setBusy(true);
    setError(null);
    try {
      const updated = await cancelBuildGoal(goal.id);
      setBuildGoals((prev) =>
        (prev ?? []).map((g) => (g.id === updated.id ? updated : g)),
      );
      setBuildOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao cancelar o objetivo");
      setBusy(false);
      return;
    }
    setBusy(false);
    await submitUtterance(goal.utterance, "text", [], {
      skipBuildDetection: true,
    });
  }

  async function onBuildOpenOrder(orderId: string) {
    try {
      setOrder(await getOrder(orderId));
      setBuildOpen(false);
      setSidebarTab("history");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Solicitação não encontrada");
    }
  }

  async function onBuildAnswerAsk(
    orderId: string,
    answers: Array<{ itemId: string; value: string }>,
  ) {
    setBusy(true);
    setError(null);
    try {
      const continuation = await answerOrderAsk(orderId, { answers });
      setStageAsk(null);
      keepBuildOnOrderFocusRef.current = true;
      setBuildOpen(true);
      setBuildFocusId(continuation.buildStepRef?.goalId ?? buildFocusId);
      // Histórico otimista: evita efeito “fantasma” limpar o foco antes do refresh.
      setHistory((prev) => {
        const withoutParent = prev.map((item) =>
          item.id === orderId
            ? {
                ...item,
                status: "done" as const,
                executionState: "finished" as const,
                message: "Respostas enviadas — etapa continua.",
                updatedAt: continuation.createdAt,
              }
            : item,
        );
        const withoutDup = withoutParent.filter((item) => item.id !== continuation.id);
        return [continuation, ...withoutDup].slice(0, 80);
      });
      // Atualiza a solicitação em foco sem sair do Construir.
      setOrder(continuation);
      lastFocusedOrderIdRef.current = continuation.id;
      void refreshBuildGoals(
        continuation.projectSlug ?? sessionsProjectSlug,
      );
      void refreshHistory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao enviar respostas",
      );
    } finally {
      setBusy(false);
    }
  }

  async function answerStageAskStep(text: string): Promise<boolean> {
    if (!stageAsk) return false;
    const item = stageAsk.ask.items[stageAsk.step];
    if (!item) return false;
    const value = text.trim();
    if (!value) {
      setError("Escreva a resposta no campo abaixo.");
      return true;
    }
    const nextAnswers = { ...stageAsk.answers, [item.id]: value };
    const isLast = stageAsk.step >= stageAsk.ask.items.length - 1;
    setUtterance("");
    if (!isLast) {
      setStageAsk({
        ...stageAsk,
        step: stageAsk.step + 1,
        answers: nextAnswers,
      });
      return true;
    }
    await onBuildAnswerAsk(
      stageAsk.orderId,
      stageAsk.ask.items.map((row) => ({
        itemId: row.id,
        value: (nextAnswers[row.id] ?? "").trim(),
      })),
    );
    return true;
  }

  async function submitUtterance(
    utterance: string,
    source: "voice" | "text",
    pendingAttachments: PendingAttachment[] = [],
    options: {
      skipBuildDetection?: boolean;
      inheritFromOrderId?: string | null;
    } = {},
  ) {
    const text = utterance.trim();
    if (!text && pendingAttachments.length === 0) {
      setError("Diga, escreva ou anexe um arquivo.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (text && pendingAttachments.length === 0 && !options.skipBuildDetection) {
        const inMethodologyGate =
          Boolean(pendingBuildRef.current) ||
          methodologyPrompt ||
          awaitingSkillRefFlag.current;

        if (
          methodologyProposals[0] &&
          /^(confirmar(\s+importa[cç][aã]o)?|sim|ok)\b/i.test(text)
        ) {
          await onConfirmMethodologyImport(methodologyProposals[0].id);
          return;
        }
        if (awaitingSkillRefFlag.current && /^cancelar$/i.test(text)) {
          setAwaitingSkill(false);
          setUtterance("");
          return;
        }
        if (
          (pendingBuildRef.current || methodologyPrompt) &&
          /^(cancelar(\s+solicitação)?)$/i.test(text)
        ) {
          dismissPendingBuild();
          setUtterance("");
          return;
        }

        // Gate aberto: resposta = metodologia. Nunca virar novo objetivo.
        if (inMethodologyGate) {
          const waitingSkill = awaitingSkillRefFlag.current;
          const alreadySkill =
            /\bskill\b/i.test(text) || /^https?:\/\/github\.com\//i.test(text);
          let detectText = text;
          if (waitingSkill || looksLikeSkillRef(text)) {
            if (!alreadySkill) detectText = `Usar a skill ${text}`;
          }
          const detection = await detectBuildGoal(detectText).catch(() => null);
          if (detection?.methodology) {
            await submitMethodologyAsk(detection.methodology);
            return;
          }
          if (waitingSkill || looksLikeSkillRef(text)) {
            await onImportSkill(text);
            return;
          }
          setError(
            "Responda com o nome/link da skill, “criar minhas etapas” ou “continuar com o Auto”.",
          );
          return;
        }

        const detection = await detectBuildGoal(text).catch(() => null);
        if (detection?.methodology) {
          await submitMethodologyAsk(detection.methodology);
          return;
        }
        if (detection?.copyPattern) {
          await submitCopyPattern(text, source, detection.copyPattern);
          return;
        }
        if (detection?.recipe) {
          await submitRecipe(text, source, detection.recipe);
          return;
        }
        if (buildOpen || detection?.isBuildGoal) {
          // Gate: pergunta metodologia antes de criar o plano.
          holdBuildForMethodology(text, source);
          return;
        }
      }
      const scope = orderContextFromAsk(searchParams, session);
      const created = await createOrder({
        utterance: text || "Analise os arquivos anexados a esta solicitação.",
        source,
        projectSlug:
          scope.projectSlug ?? session?.activeProjectSlug ?? null,
        workSessionId:
          scope.workSessionId ?? session?.activeWorkSessionId ?? null,
        inheritFromOrderId: options.inheritFromOrderId ?? null,
        attachments: pendingAttachments.map((item) => ({
          name: item.name,
          mimeType: item.mimeType,
          contentBase64: item.contentBase64,
        })),
      });
      setOrder(created);
      // Lista acompanha na hora (não espera o refresh achar o status novo).
      setHistory((prev) => {
        const index = prev.findIndex((item) => item.id === created.id);
        if (index >= 0) {
          const copy = [...prev];
          copy[index] = created;
          return copy;
        }
        return [created, ...prev].slice(0, 80);
      });
      if (created.projectSlug) {
        void refreshWorkSessions(created.projectSlug);
      }
      void refreshHistory();
      // Chip de modelo/provider pode ter sido alinhado à solicitação pai.
      void refreshSession();
      setUtterance("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao enviar solicitação");
    } finally {
      setBusy(false);
    }
  }

  async function onModelChange(next: ModelSelection) {
    setModelSelection(next);
    setBusy(true);
    setError(null);
    try {
      const updated = await setSessionModel(next);
      setSession(updated);
      setModelSelection(updated.modelSelection ?? next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar modelo",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onProviderChange(next: AgentBackendId) {
    setAgentProvider(next);
    setBusy(true);
    setError(null);
    try {
      const updated = await setSessionProvider(next);
      setSession(updated);
      setAgentProvider(updated.agentProvider ?? next);
      // Restaura o modelo salvo deste agente (ou limpa até o catálogo escolher)
      setModelSelection(updated.modelSelection ?? null);
      void refreshAgentBackends();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar executor",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onAgentLogin(
    backend: AgentBackendStatus,
    opts?: { popup?: Window | null },
  ) {
    const action = backend.loginAction;
    if (!action || action.kind !== "cli-login") return;
    const popup = opts?.popup ?? null;

    let openedInUi = false;
    const openCapturedUrl = (url: string | null) => {
      if (!url || openedInUi) return;
      openedInUi = true;
      try {
        if (popup && !popup.closed) {
          popup.location.href = url;
          return;
        }
      } catch {
        // ignore
      }
      window.open(url, "_blank", "noopener,noreferrer");
    };

    await onProviderChange(backend.id);
    loginCancelledByUserRef.current = false;
    setLoginAuthPrompt(null);
    setAuthCode("");
    setAuthCodeError(null);
    const started = await startAgentBackendLogin(backend.id);
    if (started.login.phase === "failed") {
      try {
        popup?.close();
      } catch {
        // ignore
      }
      throw new Error(started.login.detail || "Falha ao iniciar login");
    }
    openCapturedUrl(started.login.openedUrl);
    if (
      started.login.needsAuthCode ||
      started.login.phase === "awaiting_code" ||
      backend.id === "claude-code"
    ) {
      setLoginAuthPrompt({ id: backend.id, label: started.login.label });
    }

    // Antigravity: login é numa janela do `agy` (sem URL pra mesa).
    if (backend.id === "antigravity") {
      const deadline = Date.now() + 15 * 60_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2500));
        const fresh = await listAgentBackends({ fresh: true });
        setAgentBackends(fresh.backends);
        if (fresh.backends.find((item) => item.id === backend.id)?.ready) {
          try {
            popup?.close();
          } catch {
            // ignore
          }
          setLoginAuthPrompt(null);
          return;
        }
      }
      throw new Error(
        "Login Antigravity ainda não confirmado — conclua no agy e clique Atualizar.",
      );
    }

    // Claude / Codex / Cursor: acompanha OAuth até o CLI terminar.
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      const { login } = await getAgentBackendLogin(backend.id);
      openCapturedUrl(login.openedUrl);
      if (
        login.needsAuthCode ||
        login.phase === "awaiting_code"
      ) {
        setLoginAuthPrompt({ id: backend.id, label: login.label });
      }
      if (login.phase === "succeeded") {
        setLoginAuthPrompt(null);
        setAuthCode("");
        await refreshAgentBackends({ fresh: true });
        try {
          popup?.close();
        } catch {
          // ignore
        }
        return;
      }
      if (login.phase === "failed" || login.phase === "cancelled") {
        setLoginAuthPrompt(null);
        if (
          login.phase === "cancelled" &&
          loginCancelledByUserRef.current
        ) {
          return;
        }
        throw new Error(login.detail || "Login não concluído");
      }
      const fresh = await listAgentBackends({ fresh: true });
      setAgentBackends(fresh.backends);
      if (fresh.backends.find((item) => item.id === backend.id)?.ready) {
        setLoginAuthPrompt(null);
        setAuthCode("");
        try {
          popup?.close();
        } catch {
          // ignore
        }
        return;
      }
    }
    setLoginAuthPrompt(null);
    throw new Error("Login expirou — tente de novo.");
  }

  async function onSubmitLoginAuthCode() {
    if (!loginAuthPrompt) return;
    const code = authCode.trim();
    if (!code) {
      setAuthCodeError("Cole o código da página de autenticação.");
      return;
    }
    setAuthCodeBusy(true);
    setAuthCodeError(null);
    try {
      await submitAgentBackendLoginCode(loginAuthPrompt.id, code);
      setAuthCode("");
      // Mantém o diálogo aberto até o poll confirmar sucesso;
      // só esconde o erro/busy.
    } catch (err) {
      setAuthCodeError(
        err instanceof Error ? err.message : "Falha ao enviar código",
      );
    } finally {
      setAuthCodeBusy(false);
    }
  }

  async function onCancelLoginAuthCode() {
    if (!loginAuthPrompt) return;
    const id = loginAuthPrompt.id;
    loginCancelledByUserRef.current = true;
    setLoginAuthPrompt(null);
    setAuthCode("");
    setAuthCodeError(null);
    try {
      await cancelAgentBackendLogin(id);
    } catch {
      // ignore
    }
    await refreshAgentBackends();
  }

  const effectiveProvider =
    agentProvider ?? session?.agentProvider ?? defaultAgentProvider;

  useEffect(() => {
    let cancelled = false;
    void listAgentModels(effectiveProvider)
      .then((payload) => {
        if (cancelled) return;
        setAgentModels(payload.models);
        if (payload.models.length === 0) return;

        const savedForProvider =
          (effectiveProvider &&
            session?.modelSelectionByProvider?.[effectiveProvider]) ||
          null;
        const current =
          modelSelection &&
          payload.models.some((model) => model.id === modelSelection.id)
            ? modelSelection
            : null;
        const restored =
          savedForProvider &&
          payload.models.some((model) => model.id === savedForProvider.id)
            ? savedForProvider
            : null;

        if (current) return;
        if (restored) {
          void onModelChange(restored);
          return;
        }

        // Primeira vez neste agente: só então cai no primeiro do catálogo
        const first = payload.models[0];
        if (!first) return;
        const next: ModelSelection = first.parameters?.[0]?.values[0]
          ? {
              id: first.id,
              params: [
                {
                  id: first.parameters[0].id,
                  value: first.parameters[0].values[0].value,
                },
              ],
            }
          : { id: first.id };
        void onModelChange(next);
      })
      .catch(() => {
        if (!cancelled) setAgentModels([]);
      });
    return () => {
      cancelled = true;
    };
    // modelSelection de propósito fora: só recarrega ao trocar de agente
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveProvider]);

  const showModelPicker = agentModels.length > 0;
  const modelFocusLabel = formatModelSelectionLabel(
    modelSelection,
    agentModels,
  );
  /** Detalhes da solicitação: snapshot do run (failover) > chip da mesa. */
  const orderModelSelection = order?.modelSelection ?? modelSelection;
  const orderModelFocusLabel = formatModelSelectionLabel(
    orderModelSelection,
    agentModels,
  );

  function startNamingSession() {
    if (!sessionsProjectSlug) {
      setError("Ative ou filtre um projeto para criar uma sessão.");
      return;
    }
    setError(null);
    setNewSessionTitle(`Sessão ${workSessions.length + 1}`);
    setNamingSession(true);
    requestAnimationFrame(() => {
      const input = newSessionInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    });
  }

  function cancelNamingSession() {
    setNamingSession(false);
    setNewSessionTitle("");
  }

  async function confirmNewWorkSession() {
    const slug = sessionsProjectSlug;
    if (!slug) {
      setError("Ative ou filtre um projeto para criar uma sessão.");
      cancelNamingSession();
      return;
    }
    const title = newSessionTitle.trim() || `Sessão ${workSessions.length + 1}`;
    setBusy(true);
    setError(null);
    try {
      const created = await createWorkSession({ projectSlug: slug, title });
      cancelNamingSession();
      await activateWorkSession(created.id);
      await refreshSession();
      await refreshWorkSessions(slug);
      setStageAsk(null);
      skipUrlSyncRef.current = true;
      router.replace(askContextHref(pathname, slug, created.id));
      skipUrlSyncRef.current = false;
      const items = await refreshHistory({
        projectSlug: slug,
        workSessionId: created.id,
      });
      didInitialAutoFocusRef.current = true;
      setOrder(pickAutoFocusOrder(items));
      setBuildFocusId(null);
      setBuildOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar sessão");
    } finally {
      setBusy(false);
    }
  }

  /** Mantém o projeto; zera contexto LLM e substitui a work session (sem acumular). */
  async function onClearSessionContext() {
    const slug = sessionsProjectSlug || session?.activeProjectSlug;
    if (!slug || !session?.active) {
      setError("Nenhum projeto ativo para limpar a sessão.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await resetWorkSessionContext();
      await refreshSession();
      await refreshWorkSessions(slug);
      setStageAsk(null);
      setSelectedDiffPath(null);
      const remembered = projectTabMemoryRef.current[slug];
      if (remembered) {
        const nextMemory = {
          ...projectTabMemoryRef.current,
          [slug]: {
            ...remembered,
            workSessionId: created.id,
            orderId: null,
          },
        };
        projectTabMemoryRef.current = nextMemory;
        writeProjectTabMemories(nextMemory);
      }
      skipUrlSyncRef.current = true;
      router.replace(askContextHref(pathname, slug, created.id));
      skipUrlSyncRef.current = false;
      const items = await refreshHistory({
        projectSlug: slug,
        workSessionId: created.id,
      });
      didInitialAutoFocusRef.current = true;
      setOrder(pickAutoFocusOrder(items));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao limpar contexto da sessão",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onSelectWorkSession(id: string) {
    setBusy(true);
    setError(null);
    try {
      const ws = await activateWorkSession(id);
      const next = await getSession();
      setSession(next);
      const projectSlug =
        ws.projectSlug || next.activeProjectSlug || undefined;
      if (projectSlug) {
        skipUrlSyncRef.current = true;
        router.replace(askContextHref(pathname, projectSlug, id));
        skipUrlSyncRef.current = false;
      }
      const items = await refreshHistory({
        ...(projectSlug ? { projectSlug } : {}),
        workSessionId: id,
      });
      didInitialAutoFocusRef.current = true;
      setOrder(pickAutoFocusOrder(items));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao trocar sessão");
    } finally {
      setBusy(false);
    }
  }

  function ensureProjectTab(slug: string) {
    const nextSlug = slug.trim();
    if (!nextSlug) return;
    setOpenProjectTabs((prev) => {
      if (prev.includes(nextSlug)) return prev;
      const next = [...prev, nextSlug];
      writeOpenProjectTabs(next);
      return next;
    });
  }

  async function onSelectProject(slug: string) {
    if (!slug.trim()) return;
    const target = slug.trim();
    const previousSlug = session?.activeProjectSlug ?? null;

    // Congela o estado da aba que estamos deixando (antes do switch async).
    if (previousSlug && previousSlug !== target) {
      projectTabMemoryRef.current = {
        ...projectTabMemoryRef.current,
        [previousSlug]: {
          workSessionId: session?.activeWorkSessionId ?? null,
          orderId: order?.id ?? null,
          buildOpen,
          buildFocusId,
          selectedDiffPath,
          conflictOpen: conflictView.open,
          conflictPath: conflictView.path,
          selectedProjectFile,
          openProjectFiles: openProjectFiles.map((tab) => tab.path),
          showProjectBootstrap,
        },
      };
      writeProjectTabMemories(projectTabMemoryRef.current);
    }

    const remembered = projectTabMemoryRef.current[target] ?? null;
    setShowProjectBootstrap(false);
    ensureProjectTab(target);
    setBusy(true);
    setError(null);
    try {
      const listed = await listWorkSessions(target);
      let workSessionId: string;
      const rememberedSessionOk =
        Boolean(remembered?.workSessionId) &&
        listed.some((item) => item.id === remembered!.workSessionId);
      if (rememberedSessionOk) {
        workSessionId = remembered!.workSessionId!;
        await activateWorkSession(workSessionId);
      } else if (listed.length > 0) {
        workSessionId = listed[listed.length - 1]!.id;
        await activateWorkSession(workSessionId);
      } else {
        const created = await ensureWorkSession(target);
        workSessionId = created.id;
      }
      const next = await getSession();
      setSession(next);
      await refreshWorkSessions(target);

      setBuildOpen(remembered?.buildOpen ?? false);
      setBuildFocusId(remembered?.buildFocusId ?? null);
      setSelectedDiffPath(remembered?.selectedDiffPath ?? null);
      setConflictView({
        open: remembered?.conflictOpen ?? false,
        path: remembered?.conflictPath ?? null,
      });
      {
        const restoredActive = remembered?.selectedProjectFile ?? null;
        const restoredPaths = normalizeOpenProjectFiles(
          remembered?.openProjectFiles,
          restoredActive,
        );
        setOpenProjectFiles(
          restoredPaths.map((path) => ({ path })),
        );
        setSelectedProjectFile(restoredActive);
      }
      setShowProjectBootstrap(remembered?.showProjectBootstrap ?? false);

      let restoredOrder: Order | null = null;
      if (remembered?.orderId) {
        try {
          const fetched = await getOrder(remembered.orderId);
          if (fetched.projectSlug === target) {
            restoredOrder = fetched;
          }
        } catch {
          restoredOrder = null;
        }
      }

      skipUrlSyncRef.current = true;
      router.replace(askContextHref(pathname, target, workSessionId));
      skipUrlSyncRef.current = false;
      const items = await refreshHistory({
        projectSlug: target,
        workSessionId,
      });
      didInitialAutoFocusRef.current = true;
      // Em execução manda; senão atenção; senão a solicitação lembrada da aba.
      setOrder(pickAutoFocusOrder(items, restoredOrder));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao ativar projeto",
      );
    } finally {
      setBusy(false);
    }
  }

  /** Abre o projeto como aba irmã nesta janela (não cria BrowserWindow). */
  async function onOpenProjectInNewTab(slug: string) {
    if (!slug.trim()) return;
    ensureProjectTab(slug);
    await onSelectProject(slug);
  }

  async function onCloseProjectTab(slug: string) {
    const remaining = openProjectTabs.filter((item) => item !== slug);
    writeOpenProjectTabs(remaining);
    setOpenProjectTabs(remaining);
    if (projectTabMemoryRef.current[slug]) {
      const nextMemory = { ...projectTabMemoryRef.current };
      delete nextMemory[slug];
      projectTabMemoryRef.current = nextMemory;
      writeProjectTabMemories(nextMemory);
    }

    if (session?.activeProjectSlug !== slug) return;

    if (remaining.length > 0) {
      await onSelectProject(remaining[remaining.length - 1]!);
      return;
    }

    try {
      const next = await clearSession();
      setSession(next);
      setWorkSessions([]);
      setOrder(null);
      router.replace(pathname, { scroll: false });
    } catch {
      await refreshSession();
    }
  }

  async function onProjectCreated(project: Project) {
    setProjects((prev) => {
      if (prev.some((item) => item.id === project.id)) return prev;
      return [...prev, project].sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      );
    });
    ensureProjectTab(project.slug);
  }

  async function onBootstrapProjectReady(project: Project) {
    setShowProjectBootstrap(false);
    await onProjectCreated(project);
    await onSelectProject(project.slug);
  }

  function openProjectBootstrap() {
    // Jobs em outro projeto não bloqueiam abrir/adicionar projeto (trabalho paralelo).
    // Não zera a solicitação: ao fechar o bootstrap a aba volta onde estava.
    if (busy) return;
    setShowProjectBootstrap(true);
  }

  async function onProjectDeleted(project: Project) {
    setProjects((prev) => prev.filter((item) => item.id !== project.id));
    setOpenProjectTabs((prev) => {
      const next = prev.filter((slug) => slug !== project.slug);
      writeOpenProjectTabs(next);
      return next;
    });
    if (session?.activeProjectSlug === project.slug) {
      try {
        const next = await clearSession();
        setSession(next);
        setWorkSessions([]);
        didInitialAutoFocusRef.current = true;
        setOrder(null);
        router.replace(pathname, { scroll: false });
      } catch {
        await refreshSession();
      }
    }
  }

  async function onBranchChange(branch: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await setSessionBranch(branch);
      setSession(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao trocar branch");
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function onRemoveWorkSession(id: string, title: string) {
    setSessionToRemove({ id, title });
  }

  async function confirmRemoveWorkSession() {
    if (!sessionToRemove) return;
    const target = sessionToRemove;
    setBusy(true);
    setError(null);
    try {
      await deleteWorkSession(target.id);
      setSessionToRemove(null);
      await refreshSession();
      await refreshWorkSessions(sessionsProjectSlug);
      const items = await refreshHistory();
      didInitialAutoFocusRef.current = true;
      setOrder(pickAutoFocusOrder(items));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover sessão");
      setSessionToRemove(null);
    } finally {
      setBusy(false);
    }
  }

  async function onComposerSubmit(payload: {
    text: string;
    attachments: PendingAttachment[];
  }) {
    const source = "text" as const;
    if (
      stageAsk &&
      !methodologyComposerAsk &&
      payload.attachments.length === 0
    ) {
      const handled = await answerStageAskStep(payload.text);
      if (handled) return;
    }
    if (
      planConfirmGoal &&
      planConfirmGoal.status === "awaiting_plan_confirmation" &&
      !methodologyComposerAsk &&
      !stageAsk &&
      payload.attachments.length === 0
    ) {
      const text = payload.text.trim();
      const lower = text.toLowerCase();
      if (
        /^(confirmar(\s+plano)?|sim|ok)$/i.test(lower) ||
        /^confirmar\b/i.test(lower)
      ) {
        setUtterance("");
        await onBuildConfirm(planConfirmGoal);
        return;
      }
      if (/solicitação\s+avulsa/i.test(lower) || /^avulso$/i.test(lower)) {
        setUtterance("");
        await onBuildSendAsOrder(planConfirmGoal);
        return;
      }
      if (/^cancelar\b/i.test(lower)) {
        setUtterance("");
        await onBuildCancel(planConfirmGoal);
        return;
      }
    }
    await submitUtterance(payload.text, source, payload.attachments);
  }

  function openProjectFile(
    path: string,
    startEditing = false,
    returnToDiff = false,
  ) {
    const normalized = path.replace(/\\/g, "/");
    setSelectedDiffPath(null);
    setOpenProjectFiles((prev) => {
      const existing = prev.find((tab) => tab.path === normalized);
      if (existing) {
        return prev.map((tab) =>
          tab.path === normalized
            ? {
                ...tab,
                startEditing: startEditing || tab.startEditing,
                returnToDiff: returnToDiff || tab.returnToDiff,
                editEpoch: startEditing
                  ? (tab.editEpoch ?? 0) + 1
                  : tab.editEpoch,
              }
            : tab,
        );
      }
      return [
        ...prev,
        {
          path: normalized,
          startEditing,
          returnToDiff,
          editEpoch: startEditing ? 1 : 0,
        },
      ];
    });
    setSelectedProjectFile(normalized);
  }

  function closeProjectFileTab(path: string) {
    const normalized = path.replace(/\\/g, "/");
    const remaining = openProjectFiles.filter(
      (tab) => tab.path !== normalized,
    );
    setOpenProjectFiles(remaining);
    setSelectedProjectFile((current) => {
      if (current !== normalized) return current;
      return remaining[remaining.length - 1]?.path ?? null;
    });
  }



  function orderNeedsCommitMessage(current: Order | null | undefined) {
    if (!current) return false;
    // A API propõe a mensagem sempre que a mesa vai rodar o commit; sem
    // `commitMessage` não há o que exigir (ex.: commit feito pelo agente).
    return Boolean(current.commitMessage?.trim());
  }

  function resolveConfirmProject(current: Order) {
    const slug =
      confirmProjectSlug ||
      current.projectSlug ||
      session?.activeProjectSlug ||
      projects[0]?.slug ||
      "";
    const project = projects.find((item) => item.slug === slug) ?? null;
    return {
      slug,
      name: project?.name || slug || null,
    };
  }

  async function openNativeDecisionForOrder(current: Order) {
    const body =
      current.confirmationPrompt?.trim() ||
      "Confirma esta ação antes de seguir?";
    const project = resolveConfirmProject(current);
    const requireCommitMessage = orderNeedsCommitMessage(current);
    return showNativeDecisionPrompt({
      title: "Decisão necessária",
      body,
      risk: current.risk ?? (current.highImpact ? "high" : "low"),
      reason: current.reason ?? null,
      interpretedAction:
        current.interpretedAction ?? current.intent ?? null,
      effectSummary: current.effectSummary ?? null,
      limitsSummary: current.limitsSummary ?? null,
      originalCommitMessage: current.commitMessage ?? null,
      alternatives: current.alternatives ?? [],
      gitBranch: current.gitBranch ?? session?.activeBranch ?? null,
      projectSlug: project.slug || null,
      projectName: project.name,
      requireCommitMessage,
      commitMessage:
        confirmCommitMessage || current.commitMessage || null,
    });
  }

  async function applyNativeDecisionResult(
    result: Awaited<ReturnType<typeof showNativeDecisionPrompt>>,
    current: Order,
  ) {
    if (result === undefined) {
      // Preload antigo / falha IPC — não deixar o usuário sem UI.
      setDecisionDialogOpen(true);
      return;
    }
    if (!result) {
      // Fechou o popup nativo — só o resumo na mesa, sem segundo modal.
      setDecisionDialogOpen(false);
      return;
    }
    if (result.action === "reject") {
      await onReject();
      return;
    }
    if (result.projectSlug) {
      setConfirmProjectSlug(result.projectSlug);
    }
    if (typeof result.commitMessage === "string") {
      setConfirmCommitMessage(result.commitMessage);
    }
    const projectSlug =
      result.projectSlug?.trim() ||
      confirmProjectSlug ||
      current.projectSlug ||
      session?.activeProjectSlug ||
      null;
    if (!projectSlug) {
      setError("Escolha um projeto antes de confirmar.");
      setDecisionDialogOpen(true);
      return;
    }
    const commitMessage =
      result.commitMessage?.trim() ||
      confirmCommitMessage.trim() ||
      current.commitMessage ||
      null;
    const selectedAlternative = result.selectedAlternative?.trim() || null;
    if (selectedAlternative) {
      const asProject = projects.find((p) => p.slug === selectedAlternative);
      if (asProject) {
        setConfirmProjectSlug(asProject.slug);
      }
    }
    if (orderNeedsCommitMessage(current) && !commitMessage) {
      setError("Defina a mensagem do commit antes de confirmar.");
      setDecisionDialogOpen(true);
      return;
    }
    const confirmedProjectSlug =
      (selectedAlternative &&
      projects.some((p) => p.slug === selectedAlternative)
        ? selectedAlternative
        : null) || projectSlug;
    setBusy(true);
    setError(null);
    // Feedback imediato na mesa enquanto a API confirma/prepara.
    setOrder({
      ...current,
      projectSlug: confirmedProjectSlug,
      status: "running",
      executionState: "running",
      confirmationPrompt: null,
      message: "Preparando execução…",
      agentProgress: {
        phase: "Preparando…",
        detail: null,
        toolName: null,
        lastEventAt: new Date().toISOString(),
        eventCount: 0,
      },
    });
    try {
      setOrder(
        await confirmOrder(current.id, {
          projectSlug: confirmedProjectSlug,
          commitMessage,
          selectedAlternative,
        }),
      );
      void refreshHistory();
      void refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar");
      setDecisionDialogOpen(true);
      setOrder(current);
    } finally {
      setBusy(false);
    }
  }

  async function reopenDecisionPrompt() {
    if (!order || order.status !== "needs_confirmation") return;
    const useNative =
      canShowNativeDecisionPrompt() &&
      (appSettings?.nativeDecisionPopup ?? true);
    if (!useNative) {
      setDecisionDialogOpen(true);
      return;
    }
    setDecisionDialogOpen(false);
    decisionPromptOrderIdRef.current = order.id;
    const result = await openNativeDecisionForOrder(order);
    await applyNativeDecisionResult(result, order);
  }

  async function confirmTargetOrder(
    target: Order,
    selectedAlternative?: string | null,
  ) {
    const alt = selectedAlternative?.trim() || null;
    const altAsProject =
      alt && projects.some((p) => p.slug === alt) ? alt : null;
    const projectSlug =
      altAsProject ||
      confirmProjectSlug.trim() ||
      target.projectSlug ||
      session?.activeProjectSlug ||
      null;
    if (!projectSlug) {
      setError("Escolha um projeto antes de confirmar.");
      return;
    }
    if (altAsProject) {
      setConfirmProjectSlug(altAsProject);
    }
    const commitMessage =
      confirmCommitMessage.trim() || target.commitMessage || null;
    if (orderNeedsCommitMessage(target) && !commitMessage) {
      setError("Defina a mensagem do commit antes de confirmar.");
      return;
    }
    const previous = target;
    setBusy(true);
    setError(null);
    setOrder({
      ...previous,
      projectSlug,
      commitMessage,
      status: "running",
      executionState: "running",
      confirmationPrompt: null,
      message: "Preparando execução…",
      agentProgress: {
        phase: "Preparando…",
        detail: null,
        toolName: null,
        lastEventAt: new Date().toISOString(),
        eventCount: 0,
      },
    });
    try {
      const confirmed = await confirmOrder(previous.id, {
        projectSlug,
        commitMessage,
        selectedAlternative: alt,
      });
      setOrder(confirmed);
      setHistory((prev) => {
        const index = prev.findIndex((item) => item.id === confirmed.id);
        if (index < 0) return [confirmed, ...prev].slice(0, 80);
        const copy = [...prev];
        copy[index] = confirmed;
        return copy;
      });
      void refreshHistory();
      void refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar");
      setOrder(previous);
    } finally {
      setBusy(false);
    }
  }

  async function onConfirm(selectedAlternative?: string | null) {
    if (!order) return;
    await confirmTargetOrder(order, selectedAlternative);
  }

  async function rejectTargetOrder(target: Order) {
    setBusy(true);
    setError(null);
    try {
      const rejected = await rejectOrder(target.id);
      setOrder(rejected);
      setHistory((prev) => {
        const index = prev.findIndex((item) => item.id === rejected.id);
        if (index < 0) return prev;
        const copy = [...prev];
        copy[index] = rejected;
        return copy;
      });
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao rejeitar");
    } finally {
      setBusy(false);
    }
  }

  async function onReject() {
    if (!order) return;
    await rejectTargetOrder(order);
  }

  async function onStop() {
    if (!order || order.status !== "running") return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await cancelOrder(order.id));
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao parar");
    } finally {
      setBusy(false);
    }
  }

  async function onRetry() {
    if (!order) return;
    const retryable =
      order.status === "failed" ||
      order.status === "error" ||
      order.status === "cancelled" ||
      order.status === "rejected";
    if (!retryable) return;
    setBusy(true);
    setError(null);
    try {
      const created = await retryOrder(order.id);
      setOrder(created);
      if (created.projectSlug) {
        void refreshWorkSessions(created.projectSlug);
        void refreshBuildGoals(created.projectSlug);
      } else {
        void refreshBuildGoals(sessionsProjectSlug);
      }
      void refreshHistory();
      void refreshSession();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao tentar de novo",
      );
    } finally {
      setBusy(false);
    }
  }

  const latestDoneOrderIdForSession = useMemo(() => {
    if (!order) return null;
    return (
      history.find((item) => {
        if (item.status !== "done") return false;
        if (order.workSessionId) {
          return item.workSessionId === order.workSessionId;
        }
        return (
          item.projectSlug === order.projectSlug && !item.workSessionId
        );
      })?.id ?? null
    );
  }, [history, order]);

  async function onUndo() {
    if (!order?.undoBaseline) return;
    if (
      !window.confirm(
        "Desfazer só as alterações desta solicitação nesta sessão? O working tree volta ao estado de antes desta execução.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setOrder(await undoOrder(order.id));
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao desfazer");
    } finally {
      setBusy(false);
    }
  }

  async function copyAgentSummary() {
    const text = order?.agentSummary?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setSummaryCopied(true);
      if (summaryCopyTimerRef.current) {
        clearTimeout(summaryCopyTimerRef.current);
      }
      summaryCopyTimerRef.current = setTimeout(() => {
        setSummaryCopied(false);
        summaryCopyTimerRef.current = null;
      }, 1800);
    } catch {
      setError("Não foi possível copiar a resposta");
    }
  }

  useEffect(() => {
    setSummaryCopied(false);
    if (summaryCopyTimerRef.current) {
      clearTimeout(summaryCopyTimerRef.current);
      summaryCopyTimerRef.current = null;
    }
  }, [order?.id, order?.agentSummary]);

  useEffect(() => {
    return () => {
      if (summaryCopyTimerRef.current) {
        clearTimeout(summaryCopyTimerRef.current);
      }
    };
  }, []);

  const undoCandidateId =
    order?.undoBaseline &&
    order.status === "done" &&
    order.id === latestDoneOrderIdForSession
      ? order.id
      : null;
  const [undoHasChanges, setUndoHasChanges] = useState<{
    id: string;
    has: boolean;
  } | null>(null);
  useEffect(() => {
    if (!undoCandidateId) return;
    let cancelled = false;
    getOrderChanges(undoCandidateId)
      .then((c) => {
        if (!cancelled)
          setUndoHasChanges({
            id: undoCandidateId,
            has: c.available && c.total > 0,
          });
      })
      .catch(() => {
        if (!cancelled) setUndoHasChanges({ id: undoCandidateId, has: false });
      });
    return () => {
      cancelled = true;
    };
  }, [undoCandidateId]);

  const canUndo =
    Boolean(undoCandidateId) &&
    undoHasChanges?.id === undoCandidateId &&
    undoHasChanges.has;

  const canRetry =
    Boolean(order) &&
    (order!.status === "failed" ||
      order!.status === "error" ||
      order!.status === "cancelled" ||
      order!.status === "rejected");

  const stageHint = useMemo(() => {
    if (busy) {
      return "Agente ocupado — processando sua solicitação…";
    }
    if (order?.status === "running") {
      // Só a fase/status do agente — nunca `detail` (arquivos, JSON bruto).
      return headerStatus(order.agentProgress);
    }
    if (order?.status === "needs_confirmation") {
      return (
        order.confirmationPrompt?.trim() ||
        "Agente aguardando sua confirmação para seguir."
      );
    }
    if (order?.status === "failed" || order?.status === "error") {
      return (
        order.agentSummary?.trim() ||
        order.message?.trim() ||
        "Agente falhou — tente de novo ou ajuste a solicitação."
      );
    }
    if (order?.status === "cancelled") {
      return (
        order.agentSummary?.trim() ||
        "Agente parado — pronto para uma nova solicitação."
      );
    }
    if (order?.status === "rejected") {
      return "Solicitação recusada — agente pronto para outra solicitação.";
    }
    if (order?.status === "undone") {
      return "Alterações desfeitas — agente pronto.";
    }
    if (order?.status === "done") {
      return "Agente pronto — solicitação concluída.";
    }
    if (!order) {
      return "Agente pronto — digite ou anexe um arquivo.";
    }
    return "Agente pronto.";
  }, [busy, order]);

  const mascotMood: MascotMood = (() => {
    if (busy || order?.status === "running") return "working";
    if (order?.status === "needs_confirmation") return "attention";
    if (order?.status === "failed" || order?.status === "error") return "error";
    if (order?.status === "done") return "done";
    return "idle";
  })();

  const filteredQueue = useMemo(() => {
    // Sessão ativa (troca de aba) tem prioridade sobre ?projeto=&sessao= atrasado.
    const fromUrl = readAskContextQuery(searchParams);
    const projectSlug = session?.active
      ? (session.activeProjectSlug ?? undefined)
      : (fromUrl.projeto ?? session?.activeProjectSlug ?? undefined);
    const workSessionId = session?.active
      ? (session.activeWorkSessionId ?? undefined)
      : (fromUrl.sessao ?? session?.activeWorkSessionId ?? undefined);
    return history.filter((item) => {
      if (projectSlug && item.projectSlug !== projectSlug) {
        return false;
      }
      if (
        workSessionId &&
        item.workSessionId &&
        item.workSessionId !== workSessionId
      ) {
        return false;
      }
      return true;
    });
  }, [history, searchParams, session]);

  // Objetivo órfão (passo “rodando” sem solicitação viva) → limpa foco → boas-vindas.
  // Com Construir aberto, não limpa: a troca de etapa deixa um gap em que o pedido
  // novo ainda não está na fila e derrubar o foco manda o usuário de volta ao Ask/welcome.
  useEffect(() => {
    if (!buildFocusId || !buildGoals) return;
    if (buildOpenRef.current) return;
    const focused = buildGoals.find((goal) => goal.id === buildFocusId);
    if (!focused) {
      setBuildFocusId(null);
      return;
    }
    if (
      focused.status === "active" &&
      !isBuildGoalInActiveUse(focused, filteredQueue)
    ) {
      setBuildFocusId(null);
    }
  }, [buildFocusId, buildGoals, filteredQueue]);

  const datedQueue = useMemo(
    () => groupOrdersByDay(filteredQueue),
    [filteredQueue],
  );

  const attentionCount = history.filter(
    (item) => bucketFor(item) === "attention",
  ).length;
  const runningCount = history.filter(
    (item) => bucketFor(item) === "running",
  ).length;

  const didInitialAutoFocusRef = useRef(false);
  const previousWorkSessionIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const currentId = session?.activeWorkSessionId ?? null;
    if (previousWorkSessionIdRef.current === undefined) {
      if (session) {
        previousWorkSessionIdRef.current = currentId;
      }
      return;
    }
    if (previousWorkSessionIdRef.current !== currentId) {
      previousWorkSessionIdRef.current = currentId;
      // Libera autofoco → prioriza a solicitação em execução da nova sessão.
      didInitialAutoFocusRef.current = false;
      setOrder(null);
      setSelectedDiffPath(null);
    }
  }, [session]);

  // Solicitação em foco tem que existir na fila visível; senão o painel central
  // fica com “fantasma” (lista vazia / outra sessão) enquanto o detalhe continua.
  // Inbox multi-projeto pode focar solicitação fora da sessão ativa — não limpa.
  useEffect(() => {
    if (!order) return;
    if (historyLoading) return;
    if (sidebarTab === "inbox") return;
    if (filteredQueue.some((item) => item.id === order.id)) return;
    setOrder(null);
    setSelectedDiffPath(null);
  }, [filteredQueue, order, historyLoading, sidebarTab]);

  // Sem solicitação em foco (troca de sessão / ação / load): em execução > atenção > 1º.
  useEffect(() => {
    if (order) return;
    if (historyLoading) return;
    if (filteredQueue.length === 0) return;
    const preferred =
      filteredQueue.find((item) => bucketFor(item) === "running") ??
      filteredQueue.find((item) => bucketFor(item) === "attention") ??
      (!didInitialAutoFocusRef.current ? filteredQueue[0] : null);
    if (preferred) {
      didInitialAutoFocusRef.current = true;
      focusOrder(preferred);
    }
  }, [filteredQueue, order, historyLoading]);

  async function saveTelemetryConsent(accepted: boolean) {
    setTelemetryBusy(true);
    try {
      const next = await updateSettings({
        telemetryConsent: accepted ? "accepted" : "declined",
        telemetryEnabled: accepted,
      });
      setAppSettings(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar privacidade",
      );
    } finally {
      setTelemetryBusy(false);
    }
  }

  const deskProject = projects.find(
    (project) => project.slug === session?.activeProjectSlug,
  );
  // Solicitação em execução bloqueia composer/ferramentas da solicitação atual —
  // mas NÃO abas/add de projeto (jobs em paralelo em outros projetos).
  const deskLocked = busy || order?.status === "running";
  const projectsNavLocked = busy;
  const hasDeskProject = Boolean(
    session?.active && session.activeProjectSlug,
  );
  const deskToolingEnabled = Boolean(
    hasDeskProject && deskProject?.localPath,
  );
  const deskProjectLabel = deskProject?.name ?? session?.activeProjectSlug;
  const statusDotClass =
    mascotMood === "working"
      ? "bg-accent run-pulse"
      : mascotMood === "listening"
        ? "bg-accent"
        : mascotMood === "attention"
          ? "bg-warning"
          : mascotMood === "error"
            ? "bg-danger"
            : "bg-success";

  return (
    <main className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-transparent text-fg">
      {/* Title bar personalizada (Electron frameless) + abas de projeto */}
      <header className="relative z-50 shrink-0 border-b border-line/70 bg-surface/75 backdrop-blur-xl">
        <div className="desk-titlebar desk-titlebar-row flex h-10 items-center gap-2 px-2 sm:px-3">
          <div className="desk-no-drag flex shrink-0 items-center">
            <BrandLogo className="h-7 w-8" />
          </div>

          <div className="desk-no-drag flex min-w-0 flex-1 items-center gap-1.5">
            <div
              role="tablist"
              aria-label="Projetos abertos"
              className="flex min-w-0 items-center gap-1 overflow-x-auto"
            >
              {deskBooting ? (
                <SkeletonPill className="h-7 w-28" />
              ) : (
                openProjectTabs.map((slug) => {
                  const project =
                    projects.find((item) => item.slug === slug) ?? null;
                  const label = project?.name ?? slug;
                  const active = session?.activeProjectSlug === slug;
                  return (
                    <div
                      key={slug}
                      role="tab"
                      aria-selected={active}
                      className={`group inline-flex h-7 max-w-[11rem] shrink-0 items-center overflow-hidden rounded-md border text-[12px] font-medium transition ${
                        active
                          ? "border-line-strong bg-subtle text-fg"
                          : "border-transparent text-fg-muted hover:border-line hover:bg-[var(--glass-hover)] hover:text-fg"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={projectsNavLocked}
                        onClick={() => void onSelectProject(slug)}
                        title={
                          project?.localPath
                            ? `${label} — ${project.localPath}`
                            : label
                        }
                        className="flex h-full min-w-0 items-center gap-1.5 px-2 disabled:opacity-45"
                      >
                        {active ? (
                          <span
                            aria-hidden
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
                          />
                        ) : null}
                        <span className="truncate">{label}</span>
                      </button>
                      <button
                        type="button"
                        disabled={projectsNavLocked}
                        title={`Fechar ${label}`}
                        aria-label={`Fechar ${label}`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void onCloseProjectTab(slug);
                        }}
                        className="flex h-full w-6 shrink-0 items-center justify-center text-fg-muted opacity-0 transition hover:bg-danger/10 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-45"
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            <button
              type="button"
              disabled={projectsNavLocked}
              onClick={openProjectBootstrap}
              title="Abrir ou adicionar projeto"
              aria-label="Abrir ou adicionar projeto"
              aria-pressed={showProjectBootstrap}
              className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-semibold text-fg transition disabled:opacity-45 ${
                showProjectBootstrap
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line-strong bg-subtle hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M8 3.5v9M3.5 8h9" />
              </svg>
            </button>
          </div>

          <div className="desk-no-drag ml-auto flex h-full shrink-0 items-center gap-1.5 pl-1">
            {attentionCount > 0 ? (
              <span className="ui-badge bg-warning/12 text-warning">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warning" />
                {attentionCount}
                <span className="hidden sm:inline"> aguardando você</span>
              </span>
            ) : null}
            {runningCount > 0 ? (
              <span className="ui-badge bg-accent-soft text-accent">
                <span
                  aria-hidden
                  className="run-pulse h-1.5 w-1.5 rounded-full bg-accent"
                />
                {runningCount}
                <span className="hidden sm:inline"> em execução</span>
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => { window.location.hash = "#/settings"; }}
              aria-label="Configurações"
              title="Configurações"
              className="ui-icon-btn"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6.7 1.9h2.6l.3 1.2a4.8 4.8 0 0 1 1.1.6l1.2-.5 1.3 1.3-.5 1.2c.3.3.5.7.6 1.1l1.2.3v2.6l-1.2.3a4.8 4.8 0 0 1-.6 1.1l.5 1.2-1.3 1.3-1.2-.5a4.8 4.8 0 0 1-1.1.6l-.3 1.2H6.7l-.3-1.2a4.8 4.8 0 0 1-1.1-.6l-1.2.5L2.8 11l.5-1.2a4.8 4.8 0 0 1-.6-1.1L1.5 8.4V5.8l1.2-.3c.1-.4.3-.8.6-1.1l-.5-1.2L4.1 1.9l1.2.5c.3-.2.7-.5 1.1-.6l.3-1.2Z" />
      <circle cx="8" cy="8" r="2.1" />
              </svg>
            </button>
            <ThemeToggle />
            <WindowChrome />
          </div>
        </div>

        {/* Branch + ferramentas do agente */}
        <div className="desk-no-drag flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 sm:px-4">
          {deskBooting ? (
            <>
              <SkeletonPill className="h-8 w-24" />
              <SkeletonPill className="h-8 w-28" />
              <SkeletonPill className="h-8 w-32" />
              <SkeletonPill className="h-8 w-20" />
            </>
          ) : (
            <>
              {session?.active && session.activeProjectSlug ? (
                <BranchPicker
                  currentBranch={session.activeBranch}
                  disabled={deskLocked}
                  onChange={(branch) => onBranchChange(branch)}
                />
              ) : null}
              {session?.active && session.activeProjectSlug ? (
                <span
                  aria-hidden
                  className="ui-divider-v mx-0.5 hidden sm:block"
                />
              ) : null}
              {agentBackends.length > 0 ? (
                <ProviderPicker
                  backends={agentBackends}
                  selectedId={effectiveProvider}
                  disabled={deskLocked}
                  refreshing={agentBackendsRefreshing}
                  onChange={(next) => void onProviderChange(next)}
                  onRefresh={() => refreshAgentBackends({ fresh: true })}
                  onLogin={(backend, opts) => onAgentLogin(backend, opts)}
                />
              ) : null}
              {showModelPicker ? (
                <ModelPicker
                  models={agentModels}
                  selection={modelSelection}
                  disabled={deskLocked}
                  onChange={(next) => void onModelChange(next)}
                  label="Modelos"
                  provider={effectiveProvider}
                />
              ) : null}
              <span aria-hidden className="ui-divider-v mx-0.5 hidden sm:block" />
              <GitTerminalPanel
                enabled={deskToolingEnabled}
                disabled={deskLocked}
                projectLabel={deskProjectLabel}
                onOpenConflict={(path) => {
                  setSelectedDiffPath(null);
                  setSelectedProjectFile(null); // mantém openProjectFiles
                  setConflictView({ open: true, path });
                }}
              />
              <ProjectToolingPanel
                enabled={deskToolingEnabled}
                disabled={deskLocked}
                projectLabel={deskProjectLabel}
              />
              <AccountUsageMenu />
            </>
          )}
          <p
            className="flex min-w-0 basis-full items-center gap-2 pt-0.5 text-[13px] text-fg-muted md:ml-auto md:max-w-[42%] md:basis-auto md:pt-0"
            aria-live="polite"
            title={stageHint}
          >
            <span
              aria-hidden
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
            />
            <span className="truncate">{stageHint}</span>
          </p>
        </div>

        {error && (
          <div className="border-t border-line px-3 py-2 sm:px-4">
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger"
            >
              <StatusOrb state="error" tone="destructive" size={20} />
              <span className="min-w-0 break-words">{error}</span>
            </p>
          </div>
        )}
      </header>

      <div
        className={`relative z-0 grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1fr)] lg:grid-rows-1 ${
          !hasDeskProject
            ? "grid-rows-[minmax(0,1fr)]"
            : !showProjectBootstrap
              ? filesCollapsed
                ? "grid-rows-[minmax(0,0.7fr)_minmax(0,1fr)_auto] lg:grid-cols-[var(--desk-history-w)_minmax(0,1fr)_2.75rem]"
                : "grid-rows-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(12rem,0.7fr)] lg:grid-cols-[var(--desk-history-w)_minmax(0,1fr)_minmax(220px,18rem)]"
              : "grid-rows-[minmax(0,0.95fr)_minmax(0,1.1fr)] lg:grid-cols-[var(--desk-history-w)_minmax(0,1fr)]"
        }`}
        style={
          hasDeskProject
            ? ({
                ["--desk-history-w"]: `${historyWidthPx}px`,
              } as CSSProperties)
            : undefined
        }
      >
        {hasDeskProject ? (
        <aside
          aria-label="Histórico"
          className="relative z-0 flex min-h-0 flex-col overflow-hidden border-b border-line/70 bg-sidebar/80 backdrop-blur-xl lg:border-b-0 lg:border-r"
        >
          {sessionsProjectSlug ? (
            <div className="shrink-0 border-b border-line px-3 pb-2.5 pt-3 sm:px-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="ui-eyebrow">Sessões</h2>
                {session?.active && session.activeProjectSlug ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void onClearSessionContext();
                    }}
                    title="Mantém o projeto, zera o resumo acumulado da sessão e substitui esta aba (sem herdar handoff)"
                    className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-50"
                  >
                    Limpar sessão
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {workSessions.map((ws) => {
                  const active = session?.activeWorkSessionId === ws.id;
                  const canRemove = workSessions.length > 1;
                  return (
                    <div
                      key={ws.id}
                      className={`group inline-flex h-7 max-w-full items-center overflow-hidden rounded-md border text-xs font-medium transition ${
                        active
                          ? "border-line-strong bg-surface text-fg shadow-card"
                          : "border-line bg-transparent text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={busy}
                        aria-current={active || undefined}
                        onClick={() => void onSelectWorkSession(ws.id)}
                        className="flex h-full min-w-0 items-center gap-1.5 px-2.5 disabled:opacity-45"
                      >
                        {active ? (
                          <span
                            aria-hidden
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
                          />
                        ) : null}
                        <span className="truncate">{ws.title}</span>
                      </button>
                      {canRemove ? (
                        <button
                          type="button"
                          disabled={busy}
                          title={`Remover ${ws.title}`}
                          aria-label={`Remover ${ws.title}`}
                          onClick={() => onRemoveWorkSession(ws.id, ws.title)}
                          className="flex h-full items-center border-l border-line px-1.5 text-fg-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-45"
                        >
                          <CloseIcon />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
                {namingSession ? (
                  <form
                    className="inline-flex h-7 items-center overflow-hidden rounded-md border border-accent bg-surface shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_18%,transparent)]"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void confirmNewWorkSession();
                    }}
                  >
                    <label htmlFor="new-session-title" className="sr-only">
                      Nome da nova sessão
                    </label>
                    <input
                      id="new-session-title"
                      ref={newSessionInputRef}
                      value={newSessionTitle}
                      disabled={busy}
                      onChange={(e) => setNewSessionTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          cancelNamingSession();
                        }
                      }}
                      onBlur={() => {
                        if (busy) return;
                        window.setTimeout(() => {
                          if (
                            document.activeElement ===
                            newSessionInputRef.current
                          ) {
                            return;
                          }
                          cancelNamingSession();
                        }, 0);
                      }}
                      placeholder={`Sessão ${workSessions.length + 1}`}
                      className="h-full w-[8.5rem] bg-transparent px-2.5 text-xs font-medium text-fg outline-none placeholder:text-fg-muted/70 disabled:opacity-45"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      title="Criar e abrir sessão"
                      aria-label="Criar e abrir sessão"
                      onMouseDown={(e) => e.preventDefault()}
                      className="flex h-full items-center border-l border-line px-2 text-fg transition hover:bg-[var(--glass-hover)] disabled:opacity-45"
                    >
                      <CheckIcon />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={startNamingSession}
                    title="Cria e abre uma sessão limpa nesta mesa"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-line-strong px-2.5 text-xs font-medium text-fg-muted transition hover:border-fg-muted hover:text-fg disabled:opacity-45"
                  >
                    <PlusIcon />
                    Nova sessão
                  </button>
                )}
              </div>
            </div>
          ) : null}

          <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-0.5 shadow-[var(--glass-highlight)] backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setSidebarTab("history")}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  sidebarTab === "history"
                    ? "bg-[var(--glass-selected)] text-fg shadow-card"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                Solicitações
                {filteredQueue.length > 0 ? (
                  <span className="ml-1 tabular-nums text-fg-muted">
                    {filteredQueue.length}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("inbox")}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  sidebarTab === "inbox"
                    ? "bg-[var(--glass-selected)] text-fg shadow-card"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                Inbox
                {(inbox?.total ?? 0) > 0 ? (
                  <span className="ml-1 tabular-nums text-fg-muted">
                    {inbox!.total}
                  </span>
                ) : null}
              </button>
            </div>
            {sidebarTab === "inbox" && (inbox?.total ?? 0) > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onClearInbox()}
                title="Recusa confirmações pendentes e dispensa falhas"
                className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-45"
              >
                Limpar
              </button>
            ) : null}
          </div>

          <div
            ref={queueScrollRef}
            className="history-scroll flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            {sidebarTab === "inbox" ? (
              <PendingInbox
                inbox={inbox}
                projects={projects}
                selectedId={order?.id}
                busy={busy}
                onSelect={(item) => focusOrder(item)}
                onConfirm={(item) => onInboxConfirm(item)}
                onReject={(item) => void onInboxReject(item)}
                onDefer={(item) => void onInboxDefer(item)}
                onRetry={(item) => void onInboxRetry(item)}
              />
            ) : null}
            <div
              className={`flex-1 px-2 pb-3 sm:px-3 ${
                sidebarTab === "history" ? "" : "hidden"
              }`}
            >
              {historyLoading && datedQueue.length === 0 ? (
                <SkeletonListRows count={5} />
              ) : datedQueue.length === 0 ? (
                <div className="mx-1 flex min-h-[9rem] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-8 text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted shadow-card">
                    <InboxIcon />
                  </span>
                  <p className="text-sm font-medium text-fg">
                    Nenhuma solicitação ainda
                  </p>
                  <p className="max-w-[16rem] text-xs leading-relaxed text-fg-muted">
                    Escreva, fale ou anexe um arquivo no campo abaixo para
                    criar o primeiro.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {datedQueue.map((group) => (
                    <section key={group.key}>
                      <div className="sticky top-0 z-[1] bg-sidebar/80 px-2 py-1.5 backdrop-blur-xl">
                        <h2 className="ui-eyebrow">{group.label}</h2>
                      </div>
                      <ul className="space-y-0.5">
                        {group.items.map((item) => {
                          const selected = order?.id === item.id;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => focusOrder(item)}
                                aria-current={selected || undefined}
                                className="ui-row px-2.5 py-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p
                                    className="min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-medium leading-snug text-fg"
                                    title={item.utterance || "(vazio)"}
                                  >
                                    {item.utterance || "(vazio)"}
                                  </p>
                                  <StatusPill status={item.status} />
                                </div>
                                <p className="mt-1 truncate text-[11px] text-fg-muted">
                                  <span className="tabular-nums">
                                    {shortTime(item.createdAt)}
                                  </span>
                                  {item.projectSlug
                                    ? ` · ${item.projectSlug}`
                                    : ""}
                                  {item.intent
                                    ? ` · ${intentLabel(item.intent)}`
                                    : ""}
                                </p>
                                {item.agentSummary ? (
                                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-fg-muted/85">
                                    {markdownPlainText(item.agentSummary, 120)}
                                  </p>
                                ) : null}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </div>

          {buildOpen || deskSurface === "chat" ? null : (
            <FloatingComposer
              value={utterance}
              onChange={setUtterance}
              onSubmit={onComposerSubmit}
              busy={deskLocked}
              ask={deskComposerAsk}
              onAskHint={onDeskAskHint}
              projectSlug={
                sessionsProjectSlug || order?.projectSlug || null
              }
              onOpenProjectFile={
                sessionsProjectSlug || order?.projectSlug
                  ? openProjectFile
                  : undefined
              }
              placeholder={
                deskComposerAsk
                  ? stageAsk
                    ? "Escreva a resposta e envie…"
                    : planConfirmComposerAsk
                      ? "Confirme, cancele ou peça avulsa…"
                      : "Sua resposta…"
                  : undefined
              }
            />
          )}
          <HistoryResizeHandle
            widthPx={historyWidthPx}
            onWidthChange={setHistoryWidthPx}
          />
        </aside>
        ) : null}

        <section
          aria-label="Mesa de trabalho"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-transparent"
        >
          {selectedProjectFile &&
          openProjectFiles.length > 0 &&
          (sessionsProjectSlug || order?.projectSlug) ? (
            <ProjectFileTabs
              projectSlug={sessionsProjectSlug || order!.projectSlug!}
              tabs={openProjectFiles}
              activePath={selectedProjectFile}
              onSelectTab={(path) => setSelectedProjectFile(path)}
              onCloseTab={closeProjectFileTab}
              onSaved={() => {
                setFilesRefreshKey((n) => n + 1);
                if (order?.id) {
                  void refreshOrderChanges(order.id)
                    .then((updated) => {
                      setOrder((prev) =>
                        prev?.id === updated.id ? updated : prev,
                      );
                      setFilesRefreshKey((n) => n + 1);
                    })
                    .catch(() => undefined);
                }
              }}
              onShowDiff={
                order
                  ? (filePath) => {
                      setSelectedProjectFile(null);
                      setSelectedDiffPath(filePath);
                    }
                  : undefined
              }
            />
          ) : hasDeskProject && buildOpen && !showProjectBootstrap ? (
            <BuildView
              goals={buildGoals}
              focusGoalId={buildFocusId}
              loading={buildLoading}
              projectLabel={deskProjectLabel ?? "este projeto"}
              busy={busy}
              onCancel={(goal) => void onBuildCancel(goal)}
              onCancelAll={() => void onBuildCancelAll()}
              onAcceptStageSuggestion={(goal) => {
                if (!goal.stageSuggestion) return;
                void (async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await setProjectStage(goal.projectSlug, {
                      stageId: goal.stageSuggestion!.stageId,
                      fromSuggestion: true,
                    });
                    void refreshBuildGoals(goal.projectSlug);
                    void listProjects()
                      .then(setProjects)
                      .catch(() => undefined);
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Falha ao avançar a etapa",
                    );
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
              recipes={buildRecipes}
              onApplyRecipe={(recipeId) => void onApplyRecipe(recipeId)}
              pendingBuildUtterance={pendingBuild?.utterance ?? null}
              composer={
                <FloatingComposer
                  variant="centered"
                  value={utterance}
                  onChange={setUtterance}
                  onSubmit={onComposerSubmit}
                  busy={deskLocked}
                  ask={deskComposerAsk}
                  onAskHint={onDeskAskHint}
                  projectSlug={sessionsProjectSlug || null}
                  onOpenProjectFile={
                    sessionsProjectSlug ? openProjectFile : undefined
                  }
                  placeholder={
                    awaitingSkillRef
                      ? "Nome da skill ou link do GitHub…"
                      : deskComposerAsk
                        ? stageAsk
                          ? stageAsk.step >= stageAsk.ask.items.length - 1
                            ? "Escreva a resposta e envie para continuar…"
                            : "Escreva a resposta e envie para a próxima…"
                          : planConfirmComposerAsk
                            ? "Confirme, cancele ou peça avulsa…"
                            : "Sua resposta…"
                        : "O que você quer construir?"
                  }
                />
              }
            />
          ) : conflictView.open && hasDeskProject ? (
            <ConflictDiffView
              initialPath={conflictView.path}
              onClose={() => setConflictView({ open: false, path: null })}
              onResolved={() => {
                void getSessionConflicts()
                  .then(setConflictStatus)
                  .catch(() => undefined);
              }}
            />
          ) : !hasDeskProject || showProjectBootstrap ? (
            <WorkspaceEmptyState
              hasActiveProject={hasDeskProject}
              forceOpenProjects={showProjectBootstrap || !hasDeskProject}
              projects={projects}
              mascotMood={mascotMood}
              disabled={projectsNavLocked}
              onReady={onBootstrapProjectReady}
              onSelectExisting={(slug) => onSelectProject(slug)}
              onDeleted={(project) => void onProjectDeleted(project)}
            />
          ) : selectedDiffPath && order ? (
            <OrderDiffView
              orderId={order.id}
              path={selectedDiffPath}
              refreshKey={filesRefreshKey}
              onClose={() => setSelectedDiffPath(null)}
              onEdit={
                sessionsProjectSlug || order.projectSlug
                  ? () => {
                      openProjectFile(selectedDiffPath, true, true);
                    }
                  : undefined
              }
            />
          ) : deskSurface === "chat" ? (
            <ChatThread
              orders={filteredQueue}
              focusedOrderId={order?.id ?? null}
              onSelectOrder={(item) => {
                setOrder(item);
              }}
              onConfirmOrder={(item) => void confirmTargetOrder(item)}
              onRejectOrder={(item) => void rejectTargetOrder(item)}
              decisionBusy={busy}
              onOpenProjectFile={
                sessionsProjectSlug || order?.projectSlug
                  ? (path) => openProjectFile(path, false, false)
                  : undefined
              }
              composer={
                <FloatingComposer
                  variant="centered"
                  value={utterance}
                  onChange={setUtterance}
                  onSubmit={onComposerSubmit}
                  busy={deskLocked}
                  ask={deskComposerAsk}
                  onAskHint={onDeskAskHint}
                  projectSlug={
                    sessionsProjectSlug || order?.projectSlug || null
                  }
                  onOpenProjectFile={
                    sessionsProjectSlug || order?.projectSlug
                      ? openProjectFile
                      : undefined
                  }
                  placeholder={
                    deskComposerAsk
                      ? "Sua resposta…"
                      : "Pergunte qualquer coisa. @ arquivos…"
                  }
                />
              }
            />
          ) : !order ? (
            <WorkspaceEmptyState
              hasActiveProject={hasDeskProject}
              forceOpenProjects={false}
              projects={projects}
              mascotMood={mascotMood}
              disabled={projectsNavLocked}
              onReady={onBootstrapProjectReady}
              onSelectExisting={(slug) => onSelectProject(slug)}
              onDeleted={(project) => void onProjectDeleted(project)}
            />
          ) : (
            <>
              {(conflictStatus?.files.length ?? 0) > 0 ? (
                <div className="shrink-0 border-b border-danger/25 bg-danger/10 px-4 py-2.5 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-danger">
                      {conflictStatus!.files.length} arquivo(s) em conflito
                      {conflictStatus!.kind !== "none"
                        ? ` (${conflictStatus!.kind})`
                        : ""}
                      . Escolha local/remote no painel de diffs.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDiffPath(null);
                        setConflictView({
                          open: true,
                          path: conflictStatus!.files[0]?.path ?? null,
                        });
                      }}
                      className="ui-btn ui-btn-sm border border-danger/30 bg-danger/15 text-danger hover:bg-danger/25"
                    >
                      Resolver conflitos
                    </button>
                  </div>
                </div>
              ) : null}
              {/* Cabeçalho da solicitação em foco (fixo, ações sempre visíveis) */}
              <div className="shrink-0 border-b border-line/70 bg-surface/60 px-4 py-3.5 backdrop-blur-xl sm:px-5">
                <div className="flex w-full flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                      <span className="tabular-nums">
                        {shortTime(order.createdAt)}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{sourceLabel(order.source)}</span>
                    </div>
                    <h2
                      className="mt-2 line-clamp-3 min-w-0 break-words text-lg font-semibold leading-snug tracking-tight sm:text-xl"
                      title={order.utterance || "(solicitação vazia)"}
                    >
                      {order.utterance || "(solicitação vazia)"}
                    </h2>
                    {order.attachments && order.attachments.length > 0 ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {order.attachments.map((a) => (
                          <span
                            key={a.name}
                            className="inline-flex max-w-[14rem] items-center gap-1 rounded-md border border-line bg-subtle px-2 py-0.5 text-[11px] text-fg-muted"
                          >
                            <PaperclipIcon />
                            <span className="truncate">{a.name}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === "running" ? (
                      <button
                        type="button"
                        onClick={() => void onStop()}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        className="ui-btn ui-btn-danger ui-btn-sm"
                      >
                        {busy ? (
                          <LoadingLabel loading loadingText="Parando…">
                            Parar
                          </LoadingLabel>
                        ) : (
                          <>
                            <span
                              aria-hidden
                              className="inline-block h-2.5 w-2.5 rounded-[2px] bg-danger"
                            />
                            Parar
                          </>
                        )}
                      </button>
                    ) : null}
                    {canRetry ? (
                      <button
                        type="button"
                        onClick={() => void onRetry()}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        className="ui-btn ui-btn-primary ui-btn-sm"
                        title="Reenvia esta mesma solicitação (texto e anexos) sem digitar de novo"
                      >
                        <LoadingLabel loading={busy} loadingText="Reenviando…">
                          <>
                            <RetryIcon />
                            Tentar de novo
                          </>
                        </LoadingLabel>
                      </button>
                    ) : null}
                    {canUndo ? (
                      <button
                        type="button"
                        onClick={() => void onUndo()}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        className="ui-btn ui-btn-secondary ui-btn-sm"
                        title="Restaura o código ao estado de antes desta solicitação"
                      >
                        <LoadingLabel loading={busy} loadingText="Desfazendo…">
                          <>
                            <UndoIcon />
                            Desfazer
                          </>
                        </LoadingLabel>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="history-scroll min-h-0 flex-1 overflow-y-auto">
                <div className="flex w-full flex-col gap-4 px-4 py-4 sm:px-5">
                  {order.limitViolation && order.message ? (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm leading-relaxed text-danger"
                    >
                      <InfoIcon />
                      <span className="min-w-0">{order.message}</span>
                    </p>
                  ) : order.message &&
                  order.status !== "rejected" &&
                  order.status !== "running" &&
                  order.status !== "failed" &&
                  order.status !== "error" ? (
                    <p className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-fg-muted">
                      <InfoIcon />
                      <span className="min-w-0">{order.message}</span>
                    </p>
                  ) : null}

                  <OrderOutcomeHint order={order} />

                  {order.status === "accepted_stub" ||
                  order.status === "running" ? (
                    <EffectLine
                      effect={order.effectSummary}
                      limits={order.limitsSummary}
                    />
                  ) : null}

                  {order.status === "needs_confirmation" && order.userAsk ? (
                    <div className="rounded-xl border border-accent/30 bg-accent-soft/30 px-3.5 py-3">
                      <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-accent">
                        {order.userAsk.kind === "gate"
                          ? "Portão"
                          : order.userAsk.kind === "definitions"
                            ? "Definições"
                            : "Perguntas"}{" "}
                        · responda no campo abaixo
                      </p>
                      <p className="mt-1 text-sm font-medium text-fg">
                        {order.userAsk.title}
                      </p>
                      <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">
                        {stageAsk && stageAsk.orderId === order.id
                          ? `Pergunta ${stageAsk.step + 1} de ${stageAsk.ask.items.length} — use o textarea da mesa.`
                          : "As perguntas aparecem no campo de mensagem da mesa."}
                      </p>
                    </div>
                  ) : order.status === "needs_confirmation" ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/8 px-3.5 py-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <StatusOrb
                          state="waiting"
                          tone="warning"
                          size={34}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-fg">
                            Aguardando sua decisão
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-fg-muted">
                            {order.confirmationPrompt ??
                              "Confirma esta solicitação de alto impacto?"}
                          </p>
                          {order.effectSummary ? (
                            <p className="mt-1 text-xs leading-relaxed text-fg">
                              {order.effectSummary}
                              {order.limitsSummary ? (
                                <span className="text-fg-muted">
                                  {" "}
                                  {order.limitsSummary}
                                </span>
                              ) : null}
                            </p>
                          ) : null}
                          <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-fg/55">
                            {order.interpretedAction || order.intent ? (
                              <span>
                                Alvo:{" "}
                                {order.interpretedAction || order.intent}
                              </span>
                            ) : null}
                            {order.projectSlug ? (
                              <span>Projeto: {order.projectSlug}</span>
                            ) : null}
                            {(order.gitBranch || session?.activeBranch) && (
                              <span className="font-mono">
                                {order.gitBranch || session?.activeBranch}
                              </span>
                            )}
                            {order.risk ? (
                              <span>
                                Risco:{" "}
                                {order.risk === "high"
                                  ? "alto"
                                  : order.risk === "medium"
                                    ? "médio"
                                    : "baixo"}
                              </span>
                            ) : null}
                          </p>
                          {order.reason ? (
                            <p className="mt-1 line-clamp-2 text-[11px] text-fg/55">
                              {order.reason}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {!orderNeedsCommitMessage(order) &&
                        Boolean(
                          confirmProjectSlug.trim() ||
                            order.projectSlug ||
                            session?.activeProjectSlug,
                        ) ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onReject()}
                              className="ui-btn ui-btn-ghost ui-btn-sm"
                            >
                              Recusar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onConfirm()}
                              className="ui-btn ui-btn-primary ui-btn-sm"
                            >
                              Confirmar
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void reopenDecisionPrompt()}
                          className={`ui-btn ui-btn-sm ${
                            !orderNeedsCommitMessage(order) &&
                            Boolean(
                              confirmProjectSlug.trim() ||
                                order.projectSlug ||
                                session?.activeProjectSlug,
                            )
                              ? "ui-btn-secondary"
                              : "ui-btn-primary"
                          }`}
                        >
                          Abrir
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {order.agentSummary ? (
                    <article className="ui-card overflow-hidden">
                      <header className="ui-card-header">
                        <h3 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
                          {order.status === "done" ? (
                            <StatusOrb state="done" tone="success" size={30} />
                          ) : order.status === "error" ||
                            order.status === "failed" ? (
                            <StatusOrb
                              state="error"
                              tone="destructive"
                              size={30}
                            />
                          ) : null}
                          Resultado do agente
                        </h3>
                        <div className="flex items-center gap-2">
                          {order.agentRunId ? (
                            <span className="ui-kbd">
                              run {order.agentRunId.slice(0, 8)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void copyAgentSummary()}
                            className="ui-icon-btn"
                            title={
                              summaryCopied
                                ? "Copiado"
                                : "Copiar resposta do agente"
                            }
                            aria-label={
                              summaryCopied
                                ? "Resposta copiada"
                                : "Copiar resposta do agente"
                            }
                          >
                            {summaryCopied ? <CheckIcon /> : <CopyIcon />}
                          </button>
                        </div>
                      </header>
                      <div className="p-4">
                        {order.agentUsage ? (
                          <div className="mb-3">
                            <AgentUsagePanel usage={order.agentUsage} />
                          </div>
                        ) : null}
                        <AgentMarkdown
                          content={order.agentSummary}
                          onOpenProjectFile={
                            order.projectSlug || sessionsProjectSlug
                              ? openProjectFile
                              : undefined
                          }
                        />
                      </div>
                    </article>
                  ) : order.status === "running" ? (
                    <AgentRunningPanel order={order} />
                  ) : null}

                  {order.status === "done" &&
                  (order.followUps?.length ?? 0) > 0 ? (
                    <section className="space-y-2">
                      <h3 className="ui-eyebrow">Próximos passos</h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {order.followUps!.map((step) => (
                          <button
                            key={`${step.label}:${step.utterance}`}
                            type="button"
                            disabled={busy}
                            aria-busy={busy || undefined}
                            onClick={() =>
                              void submitUtterance(step.utterance, "text", [], {
                                skipBuildDetection: true,
                                inheritFromOrderId: order.id,
                              })
                            }
                            title={step.utterance}
                            className={`group flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm font-medium transition disabled:opacity-50 ${
                              step.recommended
                                ? "border-fg bg-fg text-on-fg hover:bg-fg/85"
                                : "ui-card text-fg hover:border-line-strong"
                            }`}
                          >
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <LoadingLabel
                                loading={busy}
                                loadingText="Enviando…"
                                className="justify-start"
                              >
                                {step.label}
                              </LoadingLabel>
                              {step.recommended && !busy ? (
                                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-on-fg/70">
                                  Recomendado
                                </span>
                              ) : null}
                            </span>
                            <span
                              aria-hidden
                              className="shrink-0 transition-transform group-hover:translate-x-0.5"
                            >
                              →
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ) : null}

                  <section className="ui-card overflow-hidden">
                    <header className="ui-card-header">
                      <h3 className="text-sm font-semibold tracking-tight">
                        Detalhes
                      </h3>
                    </header>
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 text-sm sm:grid-cols-3">
                      <DetailItem label="Projeto">
                        {order.projectSlug ?? "—"}
                      </DetailItem>
                      <DetailItem label="Intenção">
                        {intentLabel(order.intent)}
                      </DetailItem>
                      {order.commitMessage ? (
                        <DetailItem label="Mensagem do commit">
                          <span className="break-words">{order.commitMessage}</span>
                        </DetailItem>
                      ) : null}
                      <DetailItem label="Agente">
                        {order.agentProvider === "local" ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              aria-hidden
                              className="grid h-3.5 w-3.5 place-items-center rounded-[3px] border border-line bg-subtle text-[9px] font-bold text-fg-muted"
                            >
                              L
                            </span>
                            Agente local
                          </span>
                        ) : order.agentProvider ? (
                          <span className="inline-flex items-center gap-1.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={providerIconSrc(order.agentProvider)}
                              alt=""
                              width={14}
                              height={14}
                              className={`h-3.5 w-3.5 ${brandIconClassName(providerIconSrc(order.agentProvider))}`}
                            />
                            {providerLabel(order.agentProvider)}
                          </span>
                        ) : effectiveProvider ? (
                          <span className="inline-flex items-center gap-1.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={providerIconSrc(effectiveProvider)}
                              alt=""
                              width={14}
                              height={14}
                              className={`h-3.5 w-3.5 ${brandIconClassName(providerIconSrc(effectiveProvider))}`}
                            />
                            {providerLabel(effectiveProvider)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </DetailItem>
                      <DetailItem label="Modelo">
                        {order.agentProvider === "local" ? (
                          <span className="text-fg-muted">git na mesa</span>
                        ) : orderModelFocusLabel ? (
                          <span
                            className="inline-flex min-w-0 items-center gap-1.5"
                            title="Modelo e nível (effort) desta solicitação"
                          >
                            {(() => {
                              const modelIcon = modelBrandIconSrc(
                                orderModelSelection?.id,
                                order.agentProvider === "local"
                                  ? null
                                  : (order.agentProvider ?? effectiveProvider),
                              );
                              return modelIcon ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={modelIcon}
                                  alt=""
                                  width={14}
                                  height={14}
                                  className={`h-3.5 w-3.5 shrink-0 ${brandIconClassName(modelIcon)}`}
                                />
                              ) : null;
                            })()}
                            <span className="truncate">
                              {orderModelFocusLabel}
                            </span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </DetailItem>
                      <DetailItem label="Alto impacto">
                        {order.highImpact ? (
                          <span className="text-warning">
                            Sim
                            {order.highImpactSource === "diff"
                              ? " — diff (manter/desfazer)"
                              : order.highImpactSource === "operation"
                                ? " — operação"
                                : order.highImpactSource === "utterance"
                                  ? " — frase"
                                  : " — exige confirmação"}
                          </span>
                        ) : (
                          "Não"
                        )}
                      </DetailItem>
                      {order.decisionAudit ? (
                        <DetailItem label="Decisão">
                          <span className="flex flex-col gap-0.5">
                            <span>
                              {order.decisionAudit.action === "confirm"
                                ? "Confirmado"
                                : "Recusado"}{" "}
                              por {order.decisionAudit.actor}
                            </span>
                            <span className="text-xs text-fg-muted tabular-nums">
                              {new Date(
                                order.decisionAudit.decidedAt,
                              ).toLocaleString("pt-BR")}
                            </span>
                            {order.decisionAudit.reason ? (
                              <span className="text-xs text-fg-muted">
                                {order.decisionAudit.reason}
                              </span>
                            ) : null}
                          </span>
                        </DetailItem>
                      ) : null}
                      <DetailItem label="Confiança">
                        <span className="flex items-center gap-2">
                          <span className="tabular-nums">
                            {Math.round((order.confidence ?? 0) * 100)}%
                          </span>
                          <span
                            aria-hidden
                            className="h-1.5 w-14 overflow-hidden rounded-full bg-subtle"
                          >
                            <span
                              className="block h-full rounded-full bg-fg/70"
                              style={{
                                width: `${Math.round((order.confidence ?? 0) * 100)}%`,
                              }}
                            />
                          </span>
                        </span>
                      </DetailItem>
                      {order.agentId ? (
                        <DetailItem label="Sessão do agente">
                          <span className="text-success">Cursor ligada</span>
                        </DetailItem>
                      ) : null}
                    </dl>
                  </section>

                  {order.status === "done" && order.projectSlug ? (
                    <p className="text-xs leading-relaxed text-fg-muted">
                      Próximas solicitações sem citar o projeto usam{" "}
                      <strong className="font-medium text-fg">
                        {order.projectSlug}
                      </strong>{" "}
                      enquanto a sessão estiver ativa.
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </section>
        {hasDeskProject && !showProjectBootstrap ? (
          <OrderFilesPanel
            order={order}
            projectSlug={
              sessionsProjectSlug || order?.projectSlug || deskProject?.slug
            }
            selectedPath={selectedProjectFile ?? selectedDiffPath}
            refreshKey={filesRefreshKey}
            collapsed={filesCollapsed}
            onCollapsedChange={setFilesPanelCollapsed}
            onSelectPath={(path) => {
              if (!path) {
                setSelectedDiffPath(null);
                return;
              }
              // Aba Solicitação: diff; Editar no header abre o editor.
              setSelectedProjectFile(null);
              setSelectedDiffPath((prev) => (prev === path ? null : path));
            }}
            onOpenProjectFile={(path, changedInOrder) => {
              if (changedInOrder) {
                // Mesmo fluxo da solicitação: diff com +/- → Editar → Salvar.
                setSelectedProjectFile(null);
                setSelectedDiffPath(path);
                return;
              }
              // Arquivo fora da solicitação: view completa → Editar → Salvar.
              openProjectFile(path, false, false);
            }}
          />
        ) : null}
      </div>
      {hasDeskProject ? (
        <div className="desk-no-drag fixed bottom-5 right-5 z-40 flex items-center gap-2">
          <div
            role="group"
            aria-label="Superfície da mesa"
            className="inline-flex h-10 items-center rounded-full border border-line bg-surface/90 p-1 shadow-card backdrop-blur-md"
          >
            {(
              [
                ["ask", "Ask"],
                ["chat", "Chat"],
              ] as const
            ).map(([id, label]) => {
              const active = !buildOpen && deskSurface === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setBuildOpen(false);
                    setDeskSurface(id);
                    writeDeskSurface(id);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-subtle text-fg"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={buildOpen}
              title={
                buildOpen
                  ? "Voltar às solicitações"
                  : "Build: diga o que quer criar, a mesa monta um plano e só começa depois do seu sim"
              }
              onClick={() => {
                if (buildOpen) {
                  setBuildOpen(false);
                  return;
                }
                setSelectedDiffPath(null);
                // Retoma só plano em uso real; senão boas-vindas (sem steps órfãos).
                const resume =
                  (buildGoals ?? []).find(
                    (g) => g.status === "awaiting_plan_confirmation",
                  ) ??
                  (buildGoals ?? []).find((g) =>
                    isBuildGoalInActiveUse(g, filteredQueue),
                  ) ??
                  null;
                setBuildFocusId(resume?.id ?? null);
                setBuildOpen(true);
                void refreshBuildGoals();
              }}
              className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                buildOpen
                  ? "bg-subtle text-fg"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Build
              {(buildGoals ?? []).some(
                (g) => g.status === "awaiting_plan_confirmation",
              ) ? (
                <span
                  role="status"
                  aria-label="Plano aguardando confirmação"
                  className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500"
                />
              ) : null}
            </button>
          </div>
        </div>
      ) : null}
      <TelemetryConsentDialog
        open={appSettings?.telemetryConsent === "unset"}
        busy={telemetryBusy}
        onAccept={() => void saveTelemetryConsent(true)}
        onDecline={() => void saveTelemetryConsent(false)}
      />
      <DecisionDialog
        open={
          deskSurface !== "chat" &&
          Boolean(order?.status === "needs_confirmation") &&
          !order?.userAsk &&
          decisionDialogOpen
        }
        body={
          order?.confirmationPrompt?.trim() ||
          "Confirma esta ação antes de seguir?"
        }
        risk={order?.risk ?? (order?.highImpact ? "high" : "low")}
        reason={order?.reason ?? null}
        interpretedAction={
          order?.interpretedAction ?? order?.intent ?? null
        }
        effectSummary={effectWithCommitMessage(
          order?.effectSummary,
          order?.commitMessage,
          confirmCommitMessage,
        )}
        limitsSummary={order?.limitsSummary ?? null}
        alternatives={order?.alternatives ?? []}
        gitBranch={order?.gitBranch ?? session?.activeBranch ?? null}
        projectSlug={confirmProjectSlug}
        projectLabel={
          projects.find((project) => project.slug === confirmProjectSlug)
            ?.name ?? confirmProjectSlug
        }
        requireCommitMessage={orderNeedsCommitMessage(order)}
        commitMessage={confirmCommitMessage}
        onCommitMessageChange={setConfirmCommitMessage}
        busy={busy}
        onConfirm={(selectedAlternative) =>
          void onConfirm(selectedAlternative)
        }
        onSelectAlternative={(alt) => {
          if (projects.some((p) => p.slug === alt)) {
            setConfirmProjectSlug(alt);
          }
        }}
        onReject={() => void onReject()}
        onDismiss={() => setDecisionDialogOpen(false)}
      />
      <ConfirmDialog
        open={Boolean(sessionToRemove)}
        title={
          sessionToRemove
            ? `Remover a sessão “${sessionToRemove.title}”?`
            : "Remover sessão?"
        }
        description="O histórico das solicitações permanece; o contexto do agente desta aba deixa de ser usado."
        confirmLabel="Remover sessão"
        cancelLabel="Cancelar"
        busy={busy}
        busyLabel="Removendo…"
        tone="danger"
        onConfirm={() => void confirmRemoveWorkSession()}
        onCancel={() => setSessionToRemove(null)}
      />
      <AuthCodeDialog
        open={Boolean(loginAuthPrompt)}
        title={
          loginAuthPrompt
            ? `Autenticar ${loginAuthPrompt.label}`
            : "Código de autenticação"
        }
        description="A página do navegador mostra um código. Copie e cole aqui para concluir o login no CLI."
        value={authCode}
        busy={authCodeBusy}
        error={authCodeError}
        onChange={setAuthCode}
        onSubmit={() => void onSubmitLoginAuthCode()}
        onCancel={() => void onCancelLoginAuthCode()}
      />
    </main>
  );
}

function AskPageLoading() {
  return <AskDeskSkeleton />;
}

function providerLabel(id: AgentBackendId): string {
  switch (id) {
    case "claude-code":
      return "Claude Code";
    case "antigravity":
      return "Antigravity";
    case "codex":
      return "Codex";
    default:
      return "Cursor";
  }
}

function DetailItem({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-1 truncate font-medium text-fg">{children}</dd>
    </div>
  );
}

function Glyph({ children }: { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function PlusIcon() {
  return (
    <Glyph>
      <path d="M8 3.5v9M3.5 8h9" />
    </Glyph>
  );
}

function CloseIcon() {
  return (
    <Glyph>
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </Glyph>
  );
}

function RetryIcon() {
  return (
    <Glyph>
      <path d="M3 8a5 5 0 0 1 8.9-3.1M13 3v3.2H9.8" />
      <path d="M13 8a5 5 0 0 1-8.9 3.1M3 13v-3.2h3.2" />
    </Glyph>
  );
}

function UndoIcon() {
  return (
    <Glyph>
      <path d="M3.5 7.5H11a3 3 0 0 1 0 6H8" />
      <path d="M6 4.5 3.5 7.5 6 10.5" />
    </Glyph>
  );
}

function InfoIcon() {
  return (
    <span className="mt-[3px] inline-flex">
      <Glyph>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 7.3v3.6M8 5.2v.05" />
      </Glyph>
    </span>
  );
}

function PaperclipIcon() {
  return (
    <Glyph>
      <path d="M12.5 7.5 8 12a3 3 0 0 1-4.2-4.2l4.6-4.6a2 2 0 0 1 2.8 2.8L6.6 10.6a1 1 0 0 1-1.4-1.4L9.3 5" />
    </Glyph>
  );
}

function InboxIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d="M2 9.5 3.8 3.5h8.4L14 9.5v3H2v-3Z" />
      <path d="M2 9.5h3.5l.8 1.5h3.4l.8-1.5H14" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <rect x="5.5" y="5.5" width="7" height="7" rx="1.2" />
      <path d="M10.5 5.5V4.2A1.2 1.2 0 0 0 9.3 3H4.2A1.2 1.2 0 0 0 3 4.2v5.1A1.2 1.2 0 0 0 4.2 10.5H5.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M3.5 8.2 6.4 11l6.1-6.5" />
    </svg>
  );
}

export default function AskPage() {
  return (
    <Suspense fallback={<AskPageLoading />}>
      <AskPageContent />
    </Suspense>
  );
}
