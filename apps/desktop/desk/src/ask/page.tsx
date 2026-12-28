import { DeskDialogs } from "./desk-dialogs";
import { IntegrateDialog } from "./integrate-dialog";
import { DeskHeader } from "./desk-header";
import { DeskHistoryList } from "./desk-history-list";
import { DeskSurfaceSwitch } from "./desk-surface-switch";
import { OrderDetailView } from "./order-detail-view";
import { SessionsBar } from "./sessions-bar";
import {
  canRetryOrder,
  computeMascotMood,
  computeStageHint,
  countHistoryBuckets,
  filterQueueForContext,
  statusDotClassFor,
} from "./desk-derived";
import { useAgentLogin } from "./use-agent-login";
import { useAppSettings } from "./use-app-settings";
import { useConflictStatus } from "./use-conflict-status";
import { useOpenProjectTabs } from "./use-open-project-tabs";
import { useOrderPolling } from "./use-order-polling";
import {
  activityBySession,
  composerQueueHint,
  queueInfoByOrder,
  useProjectActivity,
} from "./project-activity";
import { useSessionUrlSync } from "./use-session-url-sync";
import { useCanUndo, useCopyAgentSummary } from "./use-order-affordances";
import { useStableCallback } from "./use-stable-callback";
import {
  isBuildGoalInActiveUse,
  normalizeOpenProjectFiles,
  orderNeedsCommitMessage,
  readProjectTabMemories,
  writeOpenProjectTabs,
  writeProjectTabMemories,
  type ProjectTabMemory,
} from "./desk-helpers";
import {
  usePathname,
  useRouter,
  useSearchParams,
} from "@/lib/navigation";
import {
  Suspense,
  useCallback,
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
  getWorktreeWork,
  type WorktreeWork,
  getOrder,
  getOrdersInbox,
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
  setSessionRouting,
  undoOrder,
  refreshOrderChanges,
  getSessionConflicts,
  type AgentBackendId,
  type AgentBackendStatus,
  type CursorModelInfo,
  type DeskSession,
  type ModelSelection,
  type RoutingMode,
  type RoutingPreference,
  type Order,
  type OrderInbox,
  type OrderInboxItem,
  type Project,
  type WorkSession,
} from "@/lib/api";
import {
  bucketFor,
  groupOrdersByDay,
} from "./ask-labels";
import {
  askContextHref,
  orderContextFromAsk,
  readAskContextQuery,
} from "./ask-context-url";
import {
  canShowNativeDecisionPrompt,
  closeNativeDecisionPrompt,
  showNativeDecisionPrompt,
} from "@/lib/native-decision";
import {
  formatModelSelectionLabel,
} from "./model-picker";
import { ConflictDiffView } from "./conflict-diff-view";
import { OrderDiffView } from "./order-diff-view";
import {
  ProjectFileTabs,
  type ProjectFileTab,
} from "./project-file-tabs";
import { OrderFilesPanel } from "./order-files-panel";
import { WorkspaceEmptyState } from "./workspace-empty-state";
import { HistoryResizeHandle } from "./history-resize-handle";
import { BuildView } from "./build-panel";
import { ChatThread } from "./chat-thread";
import {
  readDeskSurface,
  writeDeskSurface,
  type DeskSurface,
} from "./desk-surface";
import { useHistoryWidth } from "./use-history-width";
import {
  FloatingComposer,
  type ComposerAsk,
  type PendingAttachment,
} from "./floating-composer";
import {
  AskDeskSkeleton,
} from "./loading-ui";

function AskPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contextQueryKey = searchParams.toString();
  const skipUrlSyncRef = useRef(false);
  // Texto do composer vive no próprio composer (digitar não re-renderiza a página).
  // Aqui só guardamos empurrões programáticos (hint, reset) e o rascunho ao trocar de superfície.
  const [composerDraft, setComposerDraft] = useState({ text: "", rev: 0 });
  const utterance = composerDraft.text;
  const setUtterance = useCallback((text: string) => {
    setComposerDraft((prev) => ({ text, rev: prev.rev + 1 }));
  }, []);
  const persistComposerDraft = useCallback((text: string) => {
    setComposerDraft((prev) =>
      prev.text === text ? prev : { text, rev: prev.rev + 1 },
    );
  }, []);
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
  const { openProjectTabs, setOpenProjectTabs } = useOpenProjectTabs(
    session?.activeProjectSlug,
    projects,
  );
  const projectTabMemoryRef = useRef<Record<string, ProjectTabMemory>>(
    typeof window !== "undefined" ? readProjectTabMemories() : {},
  );
  const [showProjectBootstrap, setShowProjectBootstrap] = useState(false);
  const [selectedDiffPath, setSelectedDiffPath] = useState<string | null>(null);
  /** Invalida lista/diff após save manual na mesa. */
  const [filesRefreshKey, setFilesRefreshKey] = useState(0);
  const { conflictView, setConflictView, conflictStatus, setConflictStatus } =
    useConflictStatus(session?.activeProjectSlug ?? null);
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
  const decisionPromptOrderIdRef = useRef<string | null>(null);
  const { appSettings, appSettingsLoaded, telemetryBusy, saveTelemetryConsent } =
    useAppSettings(setError);
  const [namingSession, setNamingSession] = useState(false);
  const [sessionToIntegrate, setSessionToIntegrate] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [sessionToRemove, setSessionToRemove] = useState<{
    id: string;
    title: string;
    /** Trabalho que só existe na cópia isolada; null = sessão sem cópia própria. */
    work: WorktreeWork | null;
  } | null>(null);
  const [newSessionTitle, setNewSessionTitle] = useState("");
  const [newSessionIsolated, setNewSessionIsolated] = useState(false);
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
  const queueScrollRef = useRef<HTMLDivElement | null>(null);
  const newSessionInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    void refreshHistory();
  }, [
    contextQueryKey,
    session?.activeProjectSlug,
    session?.activeWorkSessionId,
  ]);

  useSessionUrlSync({
    session,
    searchParams,
    contextQueryKey,
    pathname,
    router,
    skipUrlSyncRef,
    setSession,
    setError,
    refreshWorkSessions,
  });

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

  useOrderPolling({
    order,
    history,
    session,
    searchParams,
    deskSurface,
    setOrder,
    setHistory,
    refreshHistory,
    refreshSession,
    focusOrder,
  });

  useEffect(() => {
    const root = queueScrollRef.current;
    if (!root) return;
    root.scrollTop = 0;
  }, [history.length]);

  const sessionsProjectSlug = session?.activeProjectSlug ?? null;

  /**
   * Sessão cuja pasta os arquivos da mesa leem e gravam. Com a mesa expirada, a
   * solicitação aberta ainda diz se o trabalho está numa cópia isolada.
   */
  const filesWorkSessionId =
    session?.activeWorkSessionId ??
    (order?.worktreePath ? (order.workSessionId ?? null) : null);
  const activeWorktree =
    workSessions.find((ws) => ws.id === filesWorkSessionId)?.worktree ?? null;

  // Fila da pasta da sessão aberta, mais o que roda em paralelo no projeto;
  // quando anda, o histórico acompanha.
  const projectActivity = useProjectActivity(
    sessionsProjectSlug,
    session?.activeWorkSessionId ?? null,
    `${order?.id ?? ""}:${order?.status ?? ""}`,
    () => void refreshHistory(),
  );
  const queueInfo = useMemo(
    () =>
      queueInfoByOrder(
        projectActivity,
        workSessions,
        session?.activeWorkSessionId ?? null,
      ),
    [projectActivity, workSessions, session?.activeWorkSessionId],
  );
  const sessionActivity = useMemo(
    () => activityBySession(projectActivity),
    [projectActivity],
  );
  const queueHint = composerQueueHint(
    projectActivity,
    Boolean(activeWorktree),
  );
  const activeRun = projectActivity?.current ?? null;
  const branchLockedReason = activeWorktree
    ? `Esta sessão usa uma cópia isolada, na branch ${activeWorktree.branch}. Para trocar de branch, use uma sessão comum.`
    : activeRun?.kind === "running"
      ? `Agente trabalhando em “${activeRun.title}”. Espere terminar para trocar de branch.`
      : null;
  const undoBlockedReason =
    activeRun?.kind === "running"
      ? `Agente trabalhando em “${activeRun.title}”. Espere terminar para desfazer.`
      : activeRun?.kind === "decision" && activeRun.orderId !== order?.id
        ? `Decida antes sobre as alterações de “${activeRun.title}”.`
        : null;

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

  async function onRoutingChange(patch: {
    mode?: RoutingMode;
    preference?: RoutingPreference;
  }) {
    // Otimista: o chip troca na hora; reverte se a API recusar.
    setSession((prev) =>
      prev
        ? {
            ...prev,
            routingMode: patch.mode ?? prev.routingMode,
            routingPreference: patch.preference ?? prev.routingPreference,
          }
        : prev,
    );
    setError(null);
    try {
      setSession(await setSessionRouting(patch));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar o modo de escolha",
      );
      void refreshSession();
    }
  }

  const {
    loginAuthPrompt,
    authCode,
    authCodeBusy,
    authCodeError,
    setAuthCode,
    onAgentLogin,
    onSubmitLoginAuthCode,
    onCancelLoginAuthCode,
  } = useAgentLogin({
    setAgentBackends,
    refreshAgentBackends,
    selectProvider: onProviderChange,
  });

  const effectiveProvider =
    agentProvider ?? session?.agentProvider ?? defaultAgentProvider;

  const effectiveProviderRef = useRef(effectiveProvider);
  effectiveProviderRef.current = effectiveProvider;

  async function refreshAgentModels() {
    const provider = effectiveProvider;
    try {
      const payload = await listAgentModels(provider);
      // Trocou de agente durante a consulta: esta lista não vale mais.
      if (effectiveProviderRef.current !== provider) return;
      // Sem resposta ao vivo (ex.: Ollama fechado), mantém a lista anterior.
      if (payload.source === "live") setAgentModels(payload.models);
    } catch {
      // Mantém a lista anterior.
    }
  }

  const effectiveProviderReady = agentBackends.some(
    (item) => item.id === effectiveProvider && item.ready,
  );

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
    // ou quando ele fica pronto (ex.: Ollama aberto depois da mesa)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveProvider, effectiveProviderReady]);

  const showModelPicker = agentModels.length > 0;

  // Modo Inteligente: o picker de agente/modelo fica bloqueado e espelha a
  // última decisão do roteador (agente + modelo + esforço).
  const smartMode = session?.routingMode === "smart";
  const smartRouted = useMemo(() => {
    if (!smartMode) return null;
    let best: Order | null = null;
    for (const item of order ? [order, ...history] : history) {
      // Filha de failover de cota também conta: ela trocou agente/modelo.
      if (!item.modelRouting && !item.quotaFailover) continue;
      if (!best || item.createdAt > best.createdAt) best = item;
    }
    if (!best) return null;
    const base = best.modelRouting;
    if (!best.quotaFailover) return base ?? null;
    // Failover: o chip precisa refletir o agente/modelo que realmente entrou.
    const provider = best.agentProvider ?? base?.provider ?? null;
    const model = best.modelSelection ?? base?.model ?? null;
    if (!provider) return base ?? null;
    return { ...(base ?? {}), provider, model } as NonNullable<typeof base>;
  }, [smartMode, order, history]);
  const [smartModels, setSmartModels] = useState<CursorModelInfo[]>([]);
  const smartProvider = smartRouted?.provider ?? null;
  useEffect(() => {
    if (!smartProvider || smartProvider === effectiveProvider) {
      setSmartModels([]);
      return;
    }
    let cancelled = false;
    void listAgentModels(smartProvider)
      .then((payload) => {
        if (!cancelled) setSmartModels(payload.models);
      })
      .catch(() => {
        if (!cancelled) setSmartModels([]);
      });
    return () => {
      cancelled = true;
    };
  }, [smartProvider, effectiveProvider]);
  const headerProvider = smartProvider ?? effectiveProvider;
  const headerModels =
    smartProvider && smartProvider !== effectiveProvider
      ? smartModels
      : agentModels;
  const headerModelSelection =
    smartMode && smartRouted?.model ? smartRouted.model : modelSelection;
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
    setNewSessionIsolated(false);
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
      const created = await createWorkSession({
        projectSlug: slug,
        title,
        isolated: newSessionIsolated,
      });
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
      const left = created.worktree?.uncommittedAtCreation ?? 0;
      if (left > 0) {
        setError(
          `A cópia isolada parte do último commit: ${left} ${
            left === 1 ? "arquivo sem commit ficou" : "arquivos sem commit ficaram"
          } só na pasta do projeto. Se o agente precisar deles, faça commit e crie outra sessão isolada.`,
        );
      }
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
    if (sessionHasPendingWork(session.activeWorkSessionId)) return;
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

  /** Remover a sessão deixaria órfã a solicitação que roda ou espera nela. */
  function sessionHasPendingWork(id: string | null | undefined): boolean {
    if (!id || !projectActivity) return false;
    const { current, queue, parallel } = projectActivity;
    const pending =
      (current?.kind === "running" && current.workSessionId === id) ||
      queue.some((item) => item.workSessionId === id) ||
      parallel.some(
        (item) => item.workSessionId === id && item.kind !== "decision",
      );
    if (pending) {
      setError(
        "Esta sessão tem solicitação em execução ou na fila. Pare ou tire da fila antes.",
      );
    }
    return pending;
  }

  async function onRemoveWorkSession(id: string, title: string) {
    if (sessionHasPendingWork(id)) return;
    if (!workSessions.find((ws) => ws.id === id)?.worktree) {
      setSessionToRemove({ id, title, work: null });
      return;
    }
    // Cópia isolada: mostra no diálogo o que seria perdido.
    setBusy(true);
    setError(null);
    try {
      const { work } = await getWorktreeWork(id);
      setSessionToRemove({ id, title, work });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao conferir a cópia isolada",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemoveWorkSession() {
    if (!sessionToRemove) return;
    const target = sessionToRemove;
    setBusy(true);
    setError(null);
    try {
      // Só descarta o que o diálogo mostrou; sem nada pendente, a API confere de novo.
      await deleteWorkSession(target.id, {
        discard: Boolean(
          target.work && (target.work.files > 0 || target.work.commits > 0),
        ),
      });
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

  async function onLeaveQueue(target: Order) {
    setBusy(true);
    setError(null);
    try {
      const updated = await cancelOrder(target.id);
      setOrder((prev) => (prev?.id === updated.id ? updated : prev));
      setHistory((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao tirar da fila");
      void refreshHistory();
    } finally {
      setBusy(false);
    }
  }

  /** Leva até a solicitação que está segurando a fila, mesmo em outra sessão. */
  async function onOpenQueueBlocker() {
    const target = projectActivity?.current;
    if (!target) return;
    if (target.projectSlug && target.projectSlug !== sessionsProjectSlug) {
      await onSelectProject(target.projectSlug);
    }
    if (
      target.workSessionId &&
      target.workSessionId !== session?.activeWorkSessionId
    ) {
      await onSelectWorkSession(target.workSessionId);
    }
    try {
      focusOrder(await getOrder(target.orderId));
      setSidebarTab("history");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Solicitação não encontrada");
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

  const canUndo = useCanUndo(order, latestDoneOrderIdForSession);
  const { summaryCopied, copyAgentSummary } = useCopyAgentSummary(
    order,
    setError,
  );

  const canRetry = canRetryOrder(order);

  const stageHint = useMemo(() => computeStageHint(busy, order), [busy, order]);

  const mascotMood = computeMascotMood(busy, order);

  const filteredQueue = useMemo(
    () =>
      filterQueueForContext(history, readAskContextQuery(searchParams), session),
    [history, searchParams, session],
  );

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

  const deskProject = projects.find(
    (project) => project.slug === session?.activeProjectSlug,
  );
  // Solicitação em execução bloqueia as ferramentas da solicitação atual, mas NÃO
  // o composer (o envio entra na fila) nem abas/add de projeto.
  const deskLocked = busy || order?.status === "running";
  const projectsNavLocked = busy;
  const hasDeskProject = Boolean(
    session?.active && session.activeProjectSlug,
  );
  const deskToolingEnabled = Boolean(
    hasDeskProject && deskProject?.localPath,
  );
  const deskProjectLabel = deskProject?.name ?? session?.activeProjectSlug;
  const statusDotClass = statusDotClassFor(mascotMood);

  const { attention: attentionCount, running: runningCount } = useMemo(
    () => countHistoryBuckets(history),
    [history],
  );

  const hasPendingBuildPlan = useMemo(
    () =>
      (buildGoals ?? []).some((g) => g.status === "awaiting_plan_confirmation"),
    [buildGoals],
  );
  const stageAskProgress = useMemo(
    () =>
      stageAsk
        ? {
            orderId: stageAsk.orderId,
            step: stageAsk.step,
            total: stageAsk.ask.items.length,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stageAsk?.orderId, stageAsk?.step, stageAsk?.ask.items.length],
  );

  // Handlers estáveis: componentes memo não re-renderizam a cada render da página.
  const onOpenConflict = useStableCallback((path: string) => {
    setSelectedDiffPath(null);
    setSelectedProjectFile(null); // mantém openProjectFiles
    setConflictView({ open: true, path });
  });
  const onResolveConflicts = useStableCallback(() => {
    setSelectedDiffPath(null);
    setConflictView({
      open: true,
      path: conflictStatus?.files[0]?.path ?? null,
    });
  });
  const onSelectSurface = useStableCallback((id: DeskSurface) => {
    setBuildOpen(false);
    setDeskSurface(id);
    writeDeskSurface(id);
  });
  const onToggleBuild = useStableCallback(() => {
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
  });
  const onFollowUp = useStableCallback((text: string, orderId: string) => {
    void submitUtterance(text, "text", [], {
      skipBuildDetection: true,
      inheritFromOrderId: orderId,
    });
  });
  const onOpenProjectFileSimple = useStableCallback((path: string) => {
    openProjectFile(path);
  });
  const onConfirmDecision = useStableCallback(() => {
    void onConfirm();
  });
  const onRefreshBackends = useStableCallback(() =>
    refreshAgentBackends({ fresh: true }),
  );
  const onRefreshModels = useStableCallback(refreshAgentModels);
  const onProviderChangeStable = useStableCallback((next: AgentBackendId) => {
    void onProviderChange(next);
  });
  const onModelChangeStable = useStableCallback((next: ModelSelection) => {
    void onModelChange(next);
  });
  const onRoutingChangeStable = useStableCallback(
    (patch: { mode?: RoutingMode; preference?: RoutingPreference }) => {
      void onRoutingChange(patch);
    },
  );
  const onSelectProjectStable = useStableCallback((slug: string) => {
    void onSelectProject(slug);
  });
  const onCloseProjectTabStable = useStableCallback((slug: string) => {
    void onCloseProjectTab(slug);
  });
  const onBranchChangeStable = useStableCallback((branch: string) => {
    void onBranchChange(branch);
  });
  const onAgentLoginStable = useStableCallback(
    (backend: AgentBackendStatus, opts?: { popup?: Window | null }) =>
      onAgentLogin(backend, opts),
  );
  const openProjectBootstrapStable = useStableCallback(openProjectBootstrap);
  const onClearInboxStable = useStableCallback(() => {
    void onClearInbox();
  });
  const onInboxRejectStable = useStableCallback((item: OrderInboxItem) => {
    void onInboxReject(item);
  });
  const onInboxDeferStable = useStableCallback((item: OrderInboxItem) => {
    void onInboxDefer(item);
  });
  const onInboxRetryStable = useStableCallback((item: OrderInboxItem) => {
    void onInboxRetry(item);
  });
  const onInboxConfirmStable = useStableCallback(onInboxConfirm);
  const focusOrderStable = useStableCallback(focusOrder);
  const onClearSessionContextStable = useStableCallback(() => {
    void onClearSessionContext();
  });
  const onSelectWorkSessionStable = useStableCallback((id: string) => {
    void onSelectWorkSession(id);
  });
  const onRemoveWorkSessionStable = useStableCallback(
    (id: string, title: string) => void onRemoveWorkSession(id, title),
  );
  const onIntegrateStable = useStableCallback((id: string, title: string) => {
    if (!sessionHasPendingWork(id)) setSessionToIntegrate({ id, title });
  });
  const startNamingSessionStable = useStableCallback(startNamingSession);
  const cancelNamingSessionStable = useStableCallback(cancelNamingSession);
  const confirmNewWorkSessionStable = useStableCallback(() => {
    void confirmNewWorkSession();
  });
  const onOpenQueueBlockerStable = useStableCallback(() => {
    void onOpenQueueBlocker();
  });
  const onLeaveQueueStable = useStableCallback((target: Order) => {
    void onLeaveQueue(target);
  });
  const onStopStable = useStableCallback(() => {
    void onStop();
  });
  const onRetryStable = useStableCallback(() => {
    void onRetry();
  });
  const onUndoStable = useStableCallback(() => {
    void onUndo();
  });
  const onRejectStable = useStableCallback(() => {
    void onReject();
  });
  const reopenDecisionPromptStable = useStableCallback(() => {
    void reopenDecisionPrompt();
  });
  const onTelemetryConsentStable = useStableCallback((accepted: boolean) => {
    void saveTelemetryConsent(accepted);
  });
  const onConfirmWithAlternativeStable = useStableCallback(
    (selectedAlternative?: string | null) => {
      void onConfirm(selectedAlternative);
    },
  );
  const dismissDecisionStable = useStableCallback(() =>
    setDecisionDialogOpen(false),
  );
  const confirmRemoveWorkSessionStable = useStableCallback(() => {
    void confirmRemoveWorkSession();
  });
  const cancelRemoveWorkSessionStable = useStableCallback(() =>
    setSessionToRemove(null),
  );
  const onSubmitLoginAuthCodeStable = useStableCallback(() => {
    void onSubmitLoginAuthCode();
  });
  const onCancelLoginAuthCodeStable = useStableCallback(() => {
    void onCancelLoginAuthCode();
  });
  const copyAgentSummaryStable = useStableCallback(() => {
    void copyAgentSummary();
  });

  return (
    <main className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-transparent text-fg">
      {/* Title bar personalizada (Electron frameless) + abas de projeto */}
      <DeskHeader
        deskBooting={deskBooting}
        openProjectTabs={openProjectTabs}
        projects={projects}
        session={session}
        projectsNavLocked={projectsNavLocked}
        showProjectBootstrap={showProjectBootstrap}
        attentionCount={attentionCount}
        runningCount={runningCount}
        deskLocked={deskLocked}
        branchLockedReason={branchLockedReason}
        agentBackends={agentBackends}
        effectiveProvider={headerProvider}
        agentBackendsRefreshing={agentBackendsRefreshing}
        showModelPicker={headerModels.length > 0}
        agentModels={headerModels}
        modelSelection={headerModelSelection}
        deskToolingEnabled={deskToolingEnabled}
        deskProjectLabel={deskProjectLabel}
        stageHint={stageHint}
        statusDotClass={statusDotClass}
        error={error}
        onSelectProject={onSelectProjectStable}
        onCloseProjectTab={onCloseProjectTabStable}
        openProjectBootstrap={openProjectBootstrapStable}
        onBranchChange={onBranchChangeStable}
        onProviderChange={onProviderChangeStable}
        onRefreshBackends={onRefreshBackends}
        onRefreshModels={onRefreshModels}
        onAgentLogin={onAgentLoginStable}
        onModelChange={onModelChangeStable}
        routingMode={session?.routingMode ?? "manual"}
        routingPreference={session?.routingPreference ?? "balanced"}
        onRoutingChange={onRoutingChangeStable}
        onOpenConflict={onOpenConflict}
      />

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
            <SessionsBar
              session={session}
              workSessions={workSessions}
              activity={sessionActivity}
              busy={busy}
              namingSession={namingSession}
              newSessionTitle={newSessionTitle}
              newSessionIsolated={newSessionIsolated}
              newSessionInputRef={newSessionInputRef}
              onClearSessionContext={onClearSessionContextStable}
              onIntegrate={onIntegrateStable}
              onSelectWorkSession={onSelectWorkSessionStable}
              onRemove={onRemoveWorkSessionStable}
              onStartNaming={startNamingSessionStable}
              onCancelNaming={cancelNamingSessionStable}
              onConfirmNew={confirmNewWorkSessionStable}
              onNewSessionTitleChange={setNewSessionTitle}
              onNewSessionIsolatedChange={setNewSessionIsolated}
            />
          ) : null}

          <DeskHistoryList
            sidebarTab={sidebarTab}
            onSidebarTabChange={setSidebarTab}
            filteredQueueCount={filteredQueue.length}
            datedQueue={datedQueue}
            historyLoading={historyLoading}
            inbox={inbox}
            projects={projects}
            selectedOrderId={order?.id}
            busy={busy}
            queueScrollRef={queueScrollRef}
            onFocusOrder={focusOrderStable}
            onClearInbox={onClearInboxStable}
            onInboxConfirm={onInboxConfirmStable}
            onInboxReject={onInboxRejectStable}
            onInboxDefer={onInboxDeferStable}
            onInboxRetry={onInboxRetryStable}
          />

          {buildOpen || deskSurface === "chat" ? null : (
            <FloatingComposer
              workSessionId={filesWorkSessionId}
              value={utterance}
              valueRev={composerDraft.rev}
              onChange={persistComposerDraft}
              onSubmit={onComposerSubmit}
              busy={busy}
              queueHint={queueHint}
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
              key={activeWorktree?.path ?? "project"}
              workSessionId={filesWorkSessionId}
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
                  workSessionId={filesWorkSessionId}
                  variant="centered"
                  value={utterance}
                  valueRev={composerDraft.rev}
                  onChange={persistComposerDraft}
                  onSubmit={onComposerSubmit}
                  busy={busy}
                  queueHint={queueHint}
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
              models={agentModels}
              focusedOrderId={order?.id ?? null}
              onSelectOrder={(item) => {
                setOrder(item);
              }}
              onConfirmOrder={(item) => void confirmTargetOrder(item)}
              onRejectOrder={(item) => void rejectTargetOrder(item)}
              decisionBusy={busy}
              queueInfo={queueInfo}
              onOpenQueueBlocker={onOpenQueueBlockerStable}
              onLeaveQueue={onLeaveQueueStable}
              onOpenProjectFile={
                sessionsProjectSlug || order?.projectSlug
                  ? (path) => openProjectFile(path, false, false)
                  : undefined
              }
              composer={
                <FloatingComposer
                  workSessionId={filesWorkSessionId}
                  variant="centered"
                  value={utterance}
                  valueRev={composerDraft.rev}
                  onChange={persistComposerDraft}
                  onSubmit={onComposerSubmit}
                  busy={busy}
                  queueHint={queueHint}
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
            <OrderDetailView
              order={order}
              session={session}
              conflictStatus={conflictStatus}
              busy={busy}
              canRetry={canRetry}
              canUndo={canUndo}
              undoBlockedReason={undoBlockedReason}
              queueInfo={queueInfo.get(order.id) ?? null}
              summaryCopied={summaryCopied}
              stageAsk={stageAskProgress}
              confirmProjectSlug={confirmProjectSlug}
              effectiveProvider={effectiveProvider}
              orderModelSelection={orderModelSelection}
              orderModelFocusLabel={orderModelFocusLabel}
              canOpenProjectFile={Boolean(
                order.projectSlug || sessionsProjectSlug,
              )}
              onResolveConflicts={onResolveConflicts}
              onStop={onStopStable}
              onRetry={onRetryStable}
              onUndo={onUndoStable}
              onReject={onRejectStable}
              onConfirm={onConfirmDecision}
              onReopenDecision={reopenDecisionPromptStable}
              onCopySummary={copyAgentSummaryStable}
              onFollowUp={onFollowUp}
              onOpenQueueBlocker={onOpenQueueBlockerStable}
              onLeaveQueue={onLeaveQueueStable}
              onOpenProjectFile={onOpenProjectFileSimple}
            />
          )}
        </section>
        {hasDeskProject && !showProjectBootstrap ? (
          <OrderFilesPanel
            order={order}
            workSessionId={filesWorkSessionId}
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
        <DeskSurfaceSwitch
          buildOpen={buildOpen}
          deskSurface={deskSurface}
          hasPendingPlan={hasPendingBuildPlan}
          onSelectSurface={onSelectSurface}
          onToggleBuild={onToggleBuild}
        />
      ) : null}
      {sessionToIntegrate ? (
        <IntegrateDialog
          sessionId={sessionToIntegrate.id}
          title={sessionToIntegrate.title}
          onClose={() => setSessionToIntegrate(null)}
          onIntegrated={() => setFilesRefreshKey((n) => n + 1)}
        />
      ) : null}
      <DeskDialogs
        busy={busy}
        telemetryOpen={appSettings?.telemetryConsent === "unset"}
        telemetryBusy={telemetryBusy}
        onTelemetryConsent={onTelemetryConsentStable}
        decisionOpen={
          deskSurface !== "chat" &&
          Boolean(order?.status === "needs_confirmation") &&
          !order?.userAsk &&
          decisionDialogOpen
        }
        order={order}
        activeBranch={session?.activeBranch}
        projects={projects}
        confirmProjectSlug={confirmProjectSlug}
        confirmCommitMessage={confirmCommitMessage}
        onCommitMessageChange={setConfirmCommitMessage}
        onSelectConfirmProject={setConfirmProjectSlug}
        onConfirm={onConfirmWithAlternativeStable}
        onReject={onRejectStable}
        onDismissDecision={dismissDecisionStable}
        sessionToRemoveTitle={sessionToRemove?.title ?? null}
        sessionToRemoveWork={sessionToRemove?.work ?? null}
        onConfirmRemoveSession={confirmRemoveWorkSessionStable}
        onCancelRemoveSession={cancelRemoveWorkSessionStable}
        loginLabel={loginAuthPrompt?.label ?? null}
        authCode={authCode}
        authCodeBusy={authCodeBusy}
        authCodeError={authCodeError}
        onAuthCodeChange={setAuthCode}
        onSubmitAuthCode={onSubmitLoginAuthCodeStable}
        onCancelAuthCode={onCancelLoginAuthCodeStable}
      />
    </main>
  );
}

function AskPageLoading() {
  return <AskDeskSkeleton />;
}


export default function AskPage() {
  return (
    <Suspense fallback={<AskPageLoading />}>
      <AskPageContent />
    </Suspense>
  );
}
