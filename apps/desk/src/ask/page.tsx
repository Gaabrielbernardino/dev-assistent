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
} from "react";
import {
  activateWorkSession,
  cancelOrder,
  clearSession,
  confirmOrder,
  createOrder,
  createWorkSession,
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
  type AgentBackendId,
  type AgentBackendStatus,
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
import { TelemetryConsentDialog } from "@/components/TelemetryConsentDialog";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";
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
  type DeskSurfaceMode,
} from "./ask-context-url";
import { TrailBoardView } from "./trail-board";
import type { TrailWorkerCard } from "@/lib/api";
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
import { OrderDiffView } from "./order-diff-view";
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
import { PendingInbox } from "./pending-inbox";
import { StatusOrb } from "./panel-thinking-orbs";
import {
  FloatingComposer,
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

const OPEN_PROJECT_TABS_KEY = "desk.openProjectTabs";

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

function AskPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contextQueryKey = searchParams.toString();
  const surfaceMode: DeskSurfaceMode =
    readAskContextQuery(searchParams).modo;
  const skipUrlSyncRef = useRef(false);
  const loginCancelledByUserRef = useRef(false);
  const speech = useSpeechRecognition("pt-BR");
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<Order[]>([]);
  const [inbox, setInbox] = useState<OrderInbox | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"inbox" | "history">("history");
  const [session, setSession] = useState<DeskSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [deskBooting, setDeskBooting] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [openProjectTabs, setOpenProjectTabs] = useState<string[]>(() =>
    typeof window !== "undefined" ? readOpenProjectTabs() : [],
  );
  const [showProjectBootstrap, setShowProjectBootstrap] = useState(false);
  const [selectedDiffPath, setSelectedDiffPath] = useState<string | null>(null);
  const [workSessions, setWorkSessions] = useState<WorkSession[]>([]);
  const [confirmProjectSlug, setConfirmProjectSlug] = useState("");
  const [confirmCommitMessage, setConfirmCommitMessage] = useState("");
  const [decisionDialogOpen, setDecisionDialogOpen] = useState(false);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const decisionPromptOrderIdRef = useRef<string | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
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

  async function refreshHistory(scopeOverride?: {
    projectSlug?: string;
    workSessionId?: string;
  }) {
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
      setHistory(items.slice(0, 80));
      void refreshInbox();
    } catch {
      // histórico é auxiliar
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
      void refreshHistory();
      void refreshInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao tentar de novo");
    } finally {
      setBusy(false);
    }
  }

  function onInboxConfirm(item: OrderInboxItem) {
    setOrder(item);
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

  async function refreshAgentBackends() {
    try {
      const payload = await listAgentBackends();
      setAgentBackends(payload.backends);
      setDefaultAgentProvider(payload.default);
    } catch {
      setAgentBackends([]);
    }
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
    let cancelled = false;
    void getSettings()
      .then((next) => {
        if (!cancelled) setAppSettings(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (session?.modelSelection) {
      setModelSelection(session.modelSelection);
    }
  }, [session?.modelSelection]);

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
            await createWorkSession({ projectSlug: projeto });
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

    const { modo } = readAskContextQuery(searchParams);
    router.replace(
      askContextHref(
        pathname,
        session.activeProjectSlug,
        session.activeWorkSessionId,
        modo,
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
    if (!order || order.status !== "needs_confirmation") {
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
    const useNative =
      canShowNativeDecisionPrompt() &&
      (appSettings?.nativeDecisionPopup ?? true);
    setDecisionDialogOpen(!useNative);
  }, [order, session?.activeProjectSlug, projects]);

  useEffect(() => {
    if (!order || order.status !== "needs_confirmation") return;
    if (decisionPromptOrderIdRef.current === order.id) return;
    const orderId = order.id;
    decisionPromptOrderIdRef.current = orderId;

    void (async () => {
      const useNative =
        canShowNativeDecisionPrompt() &&
        (appSettings?.nativeDecisionPopup ?? true);
      if (!useNative) {
        setDecisionDialogOpen(true);
        return;
      }
      const result = await openNativeDecisionForOrder(order);
      if (decisionPromptOrderIdRef.current !== orderId) return;
      await applyNativeDecisionResult(result, order);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, order?.status]);

  useEffect(() => {
    if (!order || order.status !== "running") return;
    const timer = window.setInterval(() => {
      void getOrder(order.id)
        .then((next) => {
          setOrder(next);
          if (
            next.status === "done" ||
            next.status === "failed" ||
            next.status === "cancelled"
          ) {
            void refreshHistory();
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [order]);

  useEffect(() => {
    const root = queueScrollRef.current;
    if (!root) return;
    root.scrollTop = 0;
  }, [history.length]);

  const sessionsProjectSlug = session?.activeProjectSlug ?? null;

  useEffect(() => {
    void refreshWorkSessions(sessionsProjectSlug);
  }, [sessionsProjectSlug]);

  async function submitUtterance(
    utterance: string,
    source: "voice" | "text",
    pendingAttachments: PendingAttachment[] = [],
  ) {
    const text = utterance.trim();
    if (!text && pendingAttachments.length === 0) {
      setError("Diga, escreva ou anexe um arquivo.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const scope = orderContextFromAsk(searchParams, session);
      const created = await createOrder({
        utterance: text || "Analise os arquivos anexados a este pedido.",
        source,
        projectSlug: scope.projectSlug ?? null,
        workSessionId: scope.workSessionId ?? null,
        attachments: pendingAttachments.map((item) => ({
          name: item.name,
          mimeType: item.mimeType,
          contentBase64: item.contentBase64,
        })),
      });
      setOrder(created);
      if (created.projectSlug) {
        void refreshWorkSessions(created.projectSlug);
      }
      void refreshHistory();
      void refreshSession();
      speech.setTranscript("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao enviar pedido");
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
        const fresh = await listAgentBackends();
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

    // Claude / Codex: acompanha OAuth até o CLI terminar.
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
        await refreshAgentBackends();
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
      const fresh = await listAgentBackends();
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
      didInitialAutoFocusRef.current = true;
      setOrder(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar sessão");
    } finally {
      setBusy(false);
    }
  }

  function setSurfaceMode(next: DeskSurfaceMode) {
    const slug =
      session?.activeProjectSlug ||
      readAskContextQuery(searchParams).projeto;
    const sessao =
      session?.activeWorkSessionId ||
      readAskContextQuery(searchParams).sessao;
    if (!slug || !sessao) {
      const params = new URLSearchParams(searchParams.toString());
      if (next === "trail") params.set("modo", "trail");
      else params.delete("modo");
      const q = params.toString();
      skipUrlSyncRef.current = true;
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
      skipUrlSyncRef.current = false;
      return;
    }
    skipUrlSyncRef.current = true;
    router.replace(askContextHref(pathname, slug, sessao, next), {
      scroll: false,
    });
    skipUrlSyncRef.current = false;
  }

  async function onOpenTrailWorker(card: TrailWorkerCard) {
    setBusy(true);
    setError(null);
    try {
      await activateWorkSession(card.workSessionId);
      const next = await getSession();
      setSession(next);
      didInitialAutoFocusRef.current = true;
      setOrder(null);
      skipUrlSyncRef.current = true;
      router.replace(
        askContextHref(
          pathname,
          card.projectSlug,
          card.workSessionId,
          "ask",
        ),
        { scroll: false },
      );
      skipUrlSyncRef.current = false;
      await refreshHistory({
        projectSlug: card.projectSlug,
        workSessionId: card.workSessionId,
      });
      await refreshWorkSessions(card.projectSlug);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao abrir worker da Trilha",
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
      didInitialAutoFocusRef.current = true;
      setOrder(null);
      const projectSlug =
        ws.projectSlug || next.activeProjectSlug || undefined;
      if (projectSlug) {
        skipUrlSyncRef.current = true;
        router.replace(
          askContextHref(pathname, projectSlug, id, surfaceMode),
        );
        skipUrlSyncRef.current = false;
      }
      await refreshHistory({
        ...(projectSlug ? { projectSlug } : {}),
        workSessionId: id,
      });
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
    setShowProjectBootstrap(false);
    ensureProjectTab(slug);
    setBusy(true);
    setError(null);
    try {
      const listed = await listWorkSessions(slug);
      let workSessionId: string;
      if (listed.length > 0) {
        workSessionId = listed[listed.length - 1]!.id;
        await activateWorkSession(workSessionId);
      } else {
        const created = await createWorkSession({ projectSlug: slug });
        workSessionId = created.id;
      }
      const next = await getSession();
      setSession(next);
      await refreshWorkSessions(slug);
      didInitialAutoFocusRef.current = true;
      setOrder(null);
      skipUrlSyncRef.current = true;
      router.replace(askContextHref(pathname, slug, workSessionId));
      skipUrlSyncRef.current = false;
      await refreshHistory({
        projectSlug: slug,
        workSessionId,
      });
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
    if (deskLocked) return;
    setOrder(null);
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
      didInitialAutoFocusRef.current = true;
      setOrder(null);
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
    const source = speech.status === "listening" ? "voice" : "text";
    if (speech.status === "listening") speech.stop();
    await submitUtterance(payload.text, source, payload.attachments);
  }



  function orderNeedsCommitMessage(current: Order | null | undefined) {
    if (!current) return false;
    if (current.commitMessage) return true;
    const action = (
      current.interpretedAction ||
      current.intent ||
      ""
    ).toLowerCase();
    return /\bcommit\b/.test(action) || /\bcommit\b/i.test(current.utterance || "");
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

  async function onConfirm(selectedAlternative?: string | null) {
    if (!order) return;
    const alt = selectedAlternative?.trim() || null;
    const altAsProject =
      alt && projects.some((p) => p.slug === alt) ? alt : null;
    const projectSlug =
      altAsProject ||
      confirmProjectSlug.trim() ||
      order.projectSlug ||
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
      confirmCommitMessage.trim() || order.commitMessage || null;
    if (orderNeedsCommitMessage(order) && !commitMessage) {
      setError("Defina a mensagem do commit antes de confirmar.");
      return;
    }
    const previous = order;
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
      setOrder(
        await confirmOrder(previous.id, {
          projectSlug,
          commitMessage,
          selectedAlternative: alt,
        }),
      );
      void refreshHistory();
      void refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar");
      setOrder(previous);
    } finally {
      setBusy(false);
    }
  }

  async function onReject() {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await rejectOrder(order.id));
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao rejeitar");
    } finally {
      setBusy(false);
    }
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
        "Desfazer só as alterações deste pedido nesta sessão? O working tree volta ao estado de antes desta execução.",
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

  const canUndo =
    Boolean(order?.undoBaseline) &&
    order?.status === "done" &&
    order.id === latestDoneOrderIdForSession;

  const canRetry =
    Boolean(order) &&
    (order!.status === "failed" ||
      order!.status === "error" ||
      order!.status === "cancelled" ||
      order!.status === "rejected");

  const listening = speech.status === "listening";
  const showFallbackHint =
    speech.status === "unsupported" ||
    speech.status === "denied" ||
    speech.status === "error";

  const stageHint = useMemo(() => {
    if (busy) {
      return "Agente ocupado — processando seu pedido…";
    }
    if (listening) {
      return "Agente pronto — ouvindo o próximo pedido.";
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
        "Agente falhou — tente de novo ou ajuste o pedido."
      );
    }
    if (order?.status === "cancelled") {
      return (
        order.agentSummary?.trim() ||
        "Agente parado — pronto para um novo pedido."
      );
    }
    if (order?.status === "rejected") {
      return "Pedido recusado — agente pronto para outro pedido.";
    }
    if (order?.status === "undone") {
      return "Alterações desfeitas — agente pronto.";
    }
    if (order?.status === "done") {
      return "Agente pronto — pedido concluído.";
    }
    if (showFallbackHint) {
      return "Agente pronto — mic indisponível; use o campo de texto.";
    }
    if (!order) {
      return "Agente pronto — digite, fale ou anexe um arquivo.";
    }
    return "Agente pronto.";
  }, [busy, listening, showFallbackHint, order]);

  const mascotMood: MascotMood = (() => {
    if (listening) return "listening";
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
      didInitialAutoFocusRef.current = true;
      setOrder(null);
    }
  }, [session]);

  useEffect(() => {
    if (order || didInitialAutoFocusRef.current) return;
    if (filteredQueue.length === 0) return;
    const preferred =
      filteredQueue.find((item) => bucketFor(item) === "attention") ??
      filteredQueue.find((item) => bucketFor(item) === "running") ??
      filteredQueue[0];
    if (preferred) {
      didInitialAutoFocusRef.current = true;
      setOrder(preferred);
    }
  }, [filteredQueue, order]);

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
  const deskLocked = busy || order?.status === "running";
  const deskToolingEnabled = Boolean(
    session?.active && session.activeProjectSlug && deskProject?.localPath,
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
                          : "border-transparent text-fg-muted hover:border-line hover:bg-subtle hover:text-fg"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={deskLocked}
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
                        disabled={deskLocked}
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
              disabled={deskLocked}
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
            <div
              role="tablist"
              aria-label="Modo da mesa"
              className="mr-1 flex items-center gap-0.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-0.5 shadow-[var(--glass-highlight)] backdrop-blur-xl"
            >
              <button
                type="button"
                role="tab"
                aria-selected={surfaceMode === "ask"}
                disabled={deskLocked}
                onClick={() => setSurfaceMode("ask")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-45 ${
                  surfaceMode === "ask"
                    ? "bg-[var(--glass-selected)] text-fg shadow-card"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                Ask
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={surfaceMode === "trail"}
                disabled={deskLocked}
                onClick={() => setSurfaceMode("trail")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-45 ${
                  surfaceMode === "trail"
                    ? "bg-[var(--glass-selected)] text-fg shadow-card"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                Trilha
              </button>
            </div>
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
                  onChange={(next) => void onProviderChange(next)}
                  onRefresh={() => void refreshAgentBackends()}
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

        {(error || speech.error) && (
          <div className="border-t border-line px-3 py-2 sm:px-4">
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger"
            >
              <StatusOrb state="error" tone="destructive" size={20} />
              <span className="min-w-0 break-words">{error ?? speech.error}</span>
            </p>
          </div>
        )}
      </header>

      {surfaceMode === "trail" ? (
        <TrailBoardView
          projectSlug={session?.activeProjectSlug ?? null}
          projectName={deskProjectLabel}
          disabled={deskLocked || busy}
          onOpenWorker={(card) => void onOpenTrailWorker(card)}
        />
      ) : null}

      <div
        className={`relative z-0 grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1fr)] lg:grid-rows-1 ${
          surfaceMode === "trail" ? "hidden" : ""
        } ${
          order && !showProjectBootstrap
            ? "grid-rows-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(12rem,0.7fr)] lg:grid-cols-[minmax(260px,22rem)_minmax(0,1fr)_minmax(220px,18rem)]"
            : "grid-rows-[minmax(0,0.95fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(280px,24rem)_minmax(0,1fr)]"
        }`}
      >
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
                    onClick={() => {
                      void clearSession()
                        .then((next) => {
                          setSession(next);
                          router.replace(pathname, { scroll: false });
                        })
                        .catch(() => undefined);
                    }}
                    title="Sai do projeto ativo e limpa o contexto da mesa"
                    className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-subtle hover:text-fg"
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
                          : "border-line bg-transparent text-fg-muted hover:bg-subtle hover:text-fg"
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
                      className="flex h-full items-center border-l border-line px-2 text-fg transition hover:bg-subtle disabled:opacity-45"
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
                Pedidos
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
                onSelect={(item) => setOrder(item)}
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
                    Nenhum pedido ainda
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
                                onClick={() => setOrder(item)}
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

          <FloatingComposer
            value={speech.transcript}
            onChange={speech.setTranscript}
            onSubmit={onComposerSubmit}
            busy={deskLocked}
            listening={listening}
            canUseVoice={speech.canUseVoice}
            onMicToggle={() => (listening ? speech.stop() : speech.start())}
            showFallbackHint={showFallbackHint}
          />
        </aside>

        <section
          aria-label="Mesa de trabalho"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-transparent"
        >
          {!order || showProjectBootstrap ? (
            <WorkspaceEmptyState
              hasActiveProject={Boolean(session?.activeProjectSlug)}
              forceOpenProjects={
                showProjectBootstrap || !session?.activeProjectSlug
              }
              projects={projects}
              mascotMood={mascotMood}
              disabled={deskLocked}
              onReady={onBootstrapProjectReady}
              onSelectExisting={(slug) => onSelectProject(slug)}
            />
          ) : selectedDiffPath ? (
            <OrderDiffView
              orderId={order.id}
              path={selectedDiffPath}
              onClose={() => setSelectedDiffPath(null)}
            />
          ) : (
            <>
              {/* Cabeçalho do pedido em foco (fixo, ações sempre visíveis) */}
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
                      title={order.utterance || "(pedido vazio)"}
                    >
                      {order.utterance || "(pedido vazio)"}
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
                        title="Reenvia este mesmo pedido (texto e anexos) sem digitar de novo"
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
                        title="Restaura o código ao estado de antes deste pedido"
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
                  {order.message &&
                  order.status !== "rejected" &&
                  order.status !== "running" ? (
                    <p className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-fg-muted">
                      <InfoIcon />
                      <span className="min-w-0">{order.message}</span>
                    </p>
                  ) : null}

                  <OrderOutcomeHint order={order} />

                  {order.status === "needs_confirmation" ? (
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
                              "Confirma este pedido de alto impacto?"}
                          </p>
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
                      <button
                        type="button"
                        onClick={() => void reopenDecisionPrompt()}
                        className="ui-btn ui-btn-primary ui-btn-sm shrink-0"
                      >
                        Abrir
                      </button>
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
                        <AgentMarkdown content={order.agentSummary} />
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
                              void submitUtterance(step.utterance, "text")
                            }
                            title={step.utterance}
                            className={`group flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm font-medium transition disabled:opacity-50 ${
                              step.recommended
                                ? "border-fg bg-fg text-on-fg hover:bg-fg/90"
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
                        ) : modelFocusLabel ? (
                          <span
                            className="inline-flex min-w-0 items-center gap-1.5"
                            title="Modelo e nível (effort) do agente ativo"
                          >
                            {(() => {
                              const modelIcon = modelBrandIconSrc(
                                modelSelection?.id,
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
                            <span className="truncate">{modelFocusLabel}</span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </DetailItem>
                      <DetailItem label="Alto impacto">
                        {order.highImpact ? (
                          <span className="text-warning">
                            Sim — exige confirmação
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
                      Próximos pedidos sem citar o projeto usam{" "}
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
        {order && !showProjectBootstrap ? (
          <OrderFilesPanel
            order={order}
            selectedPath={selectedDiffPath}
            onSelectPath={setSelectedDiffPath}
          />
        ) : null}
      </div>
      <TelemetryConsentDialog
        open={appSettings?.telemetryConsent === "unset"}
        busy={telemetryBusy}
        onAccept={() => void saveTelemetryConsent(true)}
        onDecline={() => void saveTelemetryConsent(false)}
      />
      <DecisionDialog
        open={
          Boolean(order?.status === "needs_confirmation") && decisionDialogOpen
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
        description="O histórico dos pedidos permanece; o contexto do agente desta aba deixa de ser usado."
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
