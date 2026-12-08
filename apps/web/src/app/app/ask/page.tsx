"use client";

import { AnimatedMascot, type MascotMood } from "./animated-mascot";
import { headerStatus } from "./agent-activity";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
  deleteWorkSession,
  getOrder,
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
  type DeskSession,
  type ModelSelection,
  type Order,
  type Project,
  type WorkSession,
} from "@/lib/api";
import {
  AgentMarkdown,
  markdownPlainText,
} from "@/components/AgentMarkdown";
import { AuthCodeDialog } from "@/components/AuthCodeDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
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
} from "./ask-context-url";
import { modelBrandIconSrc, providerIconSrc } from "./agent-icons";
import { BranchPicker } from "./branch-picker";
import { formatModelSelectionLabel, ModelPicker } from "./model-picker";
import { ProjectPicker } from "./project-picker";
import { ProviderPicker } from "./provider-picker";
import { AccountUsageMenu } from "./account-usage-panel";
import { AgentUsagePanel } from "./agent-usage-ui";
import { GitTerminalPanel } from "./git-terminal-panel";
import { ProjectToolingPanel } from "./project-tooling-panel";
import {
  AgentRunningPanel,
  OrderOutcomeHint,
  StatusPill,
} from "./order-status-ui";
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

function AskPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contextQueryKey = searchParams.toString();
  const skipUrlSyncRef = useRef(false);
  const loginCancelledByUserRef = useRef(false);
  const speech = useSpeechRecognition("pt-BR");
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<Order[]>([]);
  const [session, setSession] = useState<DeskSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [deskBooting, setDeskBooting] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [workSessions, setWorkSessions] = useState<WorkSession[]>([]);
  const [confirmProjectSlug, setConfirmProjectSlug] = useState("");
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

  async function refreshHistory() {
    const scope = orderContextFromAsk(searchParams, session);
    setHistoryLoading(true);
    try {
      const items = await listOrders(
        Object.keys(scope).length > 0 ? scope : undefined,
      );
      setHistory(items.slice(0, 80));
    } catch {
      // histórico é auxiliar
    } finally {
      setHistoryLoading(false);
    }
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
    if (!order || order.status !== "needs_confirmation") {
      setConfirmProjectSlug("");
      return;
    }
    setConfirmProjectSlug(
      order.projectSlug ??
        session?.activeProjectSlug ??
        projects[0]?.slug ??
        "",
    );
  }, [order, session?.activeProjectSlug, projects]);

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

  async function onSelectWorkSession(id: string) {
    setBusy(true);
    setError(null);
    try {
      await activateWorkSession(id);
      await refreshSession();
      didInitialAutoFocusRef.current = true;
      setOrder(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao trocar sessão");
    } finally {
      setBusy(false);
    }
  }

  async function onSelectProject(slug: string) {
    if (!slug.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const listed = await listWorkSessions(slug);
      if (listed.length > 0) {
        await activateWorkSession(listed[listed.length - 1].id);
      } else {
        await createWorkSession({ projectSlug: slug });
      }
      await refreshSession();
      await refreshWorkSessions(slug);
      didInitialAutoFocusRef.current = true;
      setOrder(null);
      void refreshHistory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao ativar projeto",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onOpenProjectInNewTab(slug: string) {
    if (!slug.trim()) return;
    const previousSessionId = session?.activeWorkSessionId ?? null;
    const previousProjectSlug = session?.activeProjectSlug ?? null;
    setBusy(true);
    setError(null);
    try {
      // Outro projeto = nova aba; esta aba (e o pedido em curso) permanece.
      const listed = await listWorkSessions(slug);
      let targetId: string;
      let deskChanged = false;
      if (listed.length > 0) {
        targetId = listed[listed.length - 1]!.id;
      } else {
        const created = await createWorkSession({ projectSlug: slug });
        targetId = created.id;
        deskChanged = true;
      }
      const href = askContextHref(pathname, slug, targetId);
      window.open(href, "_blank", "noopener,noreferrer");
      if (
        deskChanged &&
        previousSessionId &&
        previousSessionId !== targetId
      ) {
        await activateWorkSession(previousSessionId);
        await refreshSession();
        await refreshWorkSessions(previousProjectSlug);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Falha ao abrir projeto em nova aba",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onProjectCreated(project: Project) {
    setProjects((prev) => {
      if (prev.some((item) => item.id === project.id)) return prev;
      return [...prev, project].sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      );
    });
  }

  async function onProjectDeleted(project: Project) {
    setProjects((prev) => prev.filter((item) => item.id !== project.id));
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

  async function onConfirm() {
    if (!order) return;
    const projectSlug =
      confirmProjectSlug.trim() ||
      order.projectSlug ||
      session?.activeProjectSlug ||
      null;
    if (!projectSlug) {
      setError("Escolha um projeto antes de confirmar.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setOrder(await confirmOrder(order.id, { projectSlug }));
      void refreshHistory();
      void refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar");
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
    const scope = orderContextFromAsk(searchParams, session);
    return history.filter((item) => {
      if (scope.projectSlug && item.projectSlug !== scope.projectSlug) {
        return false;
      }
      if (
        scope.workSessionId &&
        item.workSessionId &&
        item.workSessionId !== scope.workSessionId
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

  return (
    <main className="page-grid flex h-dvh max-h-dvh flex-col overflow-hidden bg-[var(--paper)] text-[var(--ink)]">
      {/* Status da sessão (sem composer) */}
      <section className="mx-auto w-full shrink-0 border-b border-[var(--line)] bg-white/45 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Voltar para a home"
            title="Voltar para a home"
            className="relative h-14 w-14 shrink-0 rounded-full outline-none transition hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#111]/35"
          >
            <AnimatedMascot mood={mascotMood} className="h-full w-full" />
          </Link>
          <div className="min-w-0 flex-1">
            <p
              className="min-w-0 line-clamp-2 break-words text-sm font-medium leading-snug text-[var(--ink)]"
              aria-live="polite"
              title={stageHint}
            >
              {stageHint}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
              {deskBooting ? (
                <>
                  <SkeletonPill className="h-6 w-28" />
                  <SkeletonPill className="h-6 w-20" />
                  <SkeletonPill className="h-6 w-24" />
                  <SkeletonPill className="h-6 w-14" />
                </>
              ) : (
                <>
                  <ProjectPicker
                    projects={projects}
                    activeSlug={session?.activeProjectSlug}
                    disabled={busy || order?.status === "running"}
                    onSelect={(slug) => onSelectProject(slug)}
                    onOpenInNewTab={(slug) => onOpenProjectInNewTab(slug)}
                    onCreated={(project) => onProjectCreated(project)}
                    onDeleted={(project) => onProjectDeleted(project)}
                  />
                  {agentBackends.length > 0 ? (
                    <ProviderPicker
                      backends={agentBackends}
                      selectedId={effectiveProvider}
                      disabled={busy || order?.status === "running"}
                      onChange={(next) => void onProviderChange(next)}
                      onRefresh={() => void refreshAgentBackends()}
                      onLogin={(backend, opts) => onAgentLogin(backend, opts)}
                    />
                  ) : null}
                  {showModelPicker ? (
                    <ModelPicker
                      models={agentModels}
                      selection={modelSelection}
                      disabled={busy || order?.status === "running"}
                      onChange={(next) => void onModelChange(next)}
                      label="Modelos"
                    />
                  ) : null}
                  {session?.active && session.activeProjectSlug ? (
                    <BranchPicker
                      currentBranch={session.activeBranch}
                      disabled={busy || order?.status === "running"}
                      onChange={(branch) => onBranchChange(branch)}
                    />
                  ) : null}
                  <GitTerminalPanel
                    enabled={Boolean(
                      session?.active &&
                        session.activeProjectSlug &&
                        projects.find(
                          (project) =>
                            project.slug === session.activeProjectSlug,
                        )?.localPath,
                    )}
                    disabled={busy || order?.status === "running"}
                    projectLabel={
                      projects.find(
                        (project) =>
                          project.slug === session?.activeProjectSlug,
                      )?.name ?? session?.activeProjectSlug
                    }
                  />
                  <ProjectToolingPanel
                    enabled={Boolean(
                      session?.active &&
                        session.activeProjectSlug &&
                        projects.find(
                          (project) =>
                            project.slug === session.activeProjectSlug,
                        )?.localPath,
                    )}
                    disabled={busy || order?.status === "running"}
                    projectLabel={
                      projects.find(
                        (project) =>
                          project.slug === session?.activeProjectSlug,
                      )?.name ?? session?.activeProjectSlug
                    }
                  />
                  <AccountUsageMenu />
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
                      className="underline-offset-2 hover:underline"
                    >
                      limpar sessão
                    </button>
                  ) : null}
                  {attentionCount > 0 ? (
                    <span className="rounded-full bg-[#111]/08 px-2 py-0.5 font-medium text-[var(--ink)]">
                      {attentionCount} aguardando você
                    </span>
                  ) : null}
                  {runningCount > 0 ? (
                    <span className="rounded-full bg-[#1ad4c5]/18 px-2 py-0.5 font-medium text-[#0b6f66]">
                      {runningCount} em execução
                    </span>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
        {(error || speech.error) && (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-[#b42318]/25 bg-[#b42318]/08 px-3 py-2 text-sm text-[#8a1c14]"
          >
            {error ?? speech.error}
          </p>
        )}
        {sessionsProjectSlug ? (
          <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-[0.06em] text-[#111]/45">
              Sessões
            </span>
            {workSessions.map((ws) => {
              const active = session?.activeWorkSessionId === ws.id;
              const canRemove = workSessions.length > 1;
              return (
                <div
                  key={ws.id}
                  className={`inline-flex shrink-0 items-center overflow-hidden rounded-full border text-xs font-medium transition ${
                    active
                      ? "border-[#111]/55 bg-[var(--ink)] text-[#f3f2ee]"
                      : "border-[#111]/18 bg-white/70 text-[var(--ink)]"
                  }`}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onSelectWorkSession(ws.id)}
                    className={`px-3 py-1 transition disabled:opacity-45 ${
                      active ? "" : "hover:bg-[#111]/06"
                    }`}
                  >
                    {ws.title}
                  </button>
                  {canRemove ? (
                    <button
                      type="button"
                      disabled={busy}
                      title={`Remover ${ws.title}`}
                      aria-label={`Remover ${ws.title}`}
                      onClick={() => onRemoveWorkSession(ws.id, ws.title)}
                      className={`border-l px-2 py-1 transition disabled:opacity-45 ${
                        active
                          ? "border-white/25 hover:bg-white/15"
                          : "border-[#111]/12 hover:bg-[#b42318]/10 hover:text-[#8a1c14]"
                      }`}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              );
            })}
            {namingSession ? (
              <form
                className="inline-flex shrink-0 items-center overflow-hidden rounded-full border border-[#111]/40 bg-white shadow-[0_8px_20px_-14px_rgba(17,17,17,0.55)]"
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
                      if (document.activeElement === newSessionInputRef.current) {
                        return;
                      }
                      cancelNamingSession();
                    }, 0);
                  }}
                  placeholder={`Sessão ${workSessions.length + 1}`}
                  className="w-[9.5rem] bg-transparent px-3 py-1 text-xs font-medium text-[var(--ink)] outline-none placeholder:text-[#111]/35 disabled:opacity-45"
                />
                <button
                  type="submit"
                  disabled={busy}
                  title="Criar e abrir sessão"
                  aria-label="Criar e abrir sessão"
                  onMouseDown={(e) => e.preventDefault()}
                  className="border-l border-[#111]/12 px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition hover:bg-[#111]/06 disabled:opacity-45"
                >
                  ✓
                </button>
              </form>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={startNamingSession}
                title="Cria e abre uma sessão limpa nesta Ask"
                className="shrink-0 rounded-full border border-dashed border-[#111]/28 px-3 py-1 text-xs font-medium text-[var(--muted)] transition hover:border-[#111]/55 hover:text-[var(--ink)] disabled:opacity-45"
              >
                + Nova sessão
              </button>
            )}
          </div>
        ) : null}
      </section>

      <div className="mx-auto grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-[minmax(0,0.95fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(240px,28%)_minmax(0,1fr)] lg:grid-rows-1">
        <aside
          aria-label="Histórico"
          className="flex min-h-0 flex-col border-b border-[var(--line)] bg-[#ecebe6]/70 lg:border-b-0 lg:border-r"
        >
          <div className="shrink-0 border-b border-[var(--line)] px-4 py-3 sm:px-5">
            <h1 className="text-base font-semibold tracking-tight">
              Histórico
            </h1>
          </div>

          <div
            ref={queueScrollRef}
            className="history-scroll flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            <div className="flex-1 px-3 py-3 sm:px-4">
              {historyLoading && datedQueue.length === 0 ? (
                <SkeletonListRows count={5} />
              ) : datedQueue.length === 0 ? (
                <div className="flex min-h-[8rem] items-center justify-center rounded-2xl border border-dashed border-[var(--line)] px-4 py-8 text-center text-sm text-[var(--muted)]">
                  Nenhum pedido ainda. Use o campo abaixo para criar o primeiro.
                </div>
              ) : (
                <div className="space-y-5">
                  {datedQueue.map((group) => (
                    <section key={group.key}>
                      <div className="sticky top-0 z-[1] mb-2 bg-[#ecebe6]/95 px-1 py-1 backdrop-blur-sm">
                        <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#111]/50">
                          {group.label}
                        </h2>
                      </div>
                      <ul className="space-y-1.5">
                        {group.items.map((item) => {
                          const selected = order?.id === item.id;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => setOrder(item)}
                                className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                                  selected
                                    ? "border-[#111]/40 bg-white shadow-[0_10px_28px_-18px_rgba(17,17,17,0.45)]"
                                    : "border-transparent bg-white/50 hover:border-[var(--line)] hover:bg-white/80"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p
                                    className="min-w-0 flex-1 line-clamp-2 break-words text-sm font-medium leading-snug text-[var(--ink)]"
                                    title={item.utterance || "(vazio)"}
                                  >
                                    {item.utterance || "(vazio)"}
                                  </p>
                                  <StatusPill status={item.status} />
                                </div>
                                <p className="mt-1 text-[11px] text-[var(--muted)]">
                                  {shortTime(item.createdAt)}
                                  {item.projectSlug
                                    ? ` · ${item.projectSlug}`
                                    : ""}
                                  {item.intent
                                    ? ` · ${intentLabel(item.intent)}`
                                    : ""}
                                </p>
                                {item.agentSummary ? (
                                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#111]/65">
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
            busy={busy || order?.status === "running"}
            listening={listening}
            canUseVoice={speech.canUseVoice}
            onMicToggle={() => (listening ? speech.stop() : speech.start())}
            showFallbackHint={showFallbackHint}
          />
        </aside>

        <section
          aria-label="Mesa de trabalho"
          className="flex min-h-0 min-w-0 flex-col bg-white/55"
        >
          {!order ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-lg font-semibold tracking-tight">Mesa vazia</p>
              <p className="max-w-sm text-sm leading-relaxed text-[var(--muted)]">
                Crie um pedido no histórico. A mesa mostra o trabalho em foco —
                confirmação, execução e resultado.
              </p>
            </div>
          ) : (
            <>
              <div className="shrink-0 border-b border-[var(--line)] px-3 py-2.5 sm:px-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-[0.06em] text-[#111]/45">
                      Trabalho em foco
                    </p>
                    <h2
                      className="mt-1 line-clamp-2 min-w-0 break-words text-lg font-semibold leading-snug tracking-tight sm:text-xl"
                      title={order.utterance || "(pedido vazio)"}
                    >
                      {order.utterance || "(pedido vazio)"}
                    </h2>
                    {order.attachments && order.attachments.length > 0 ? (
                      <p className="mt-1 text-[11px] text-[var(--muted)]">
                        {order.attachments.length} anexo
                        {order.attachments.length === 1 ? "" : "s"}:{" "}
                        {order.attachments.map((a) => a.name).join(", ")}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      <StatusPill status={order.status} size="md" />
                      <span>{order.projectSlug ?? "sem projeto"}</span>
                      <span>·</span>
                      <span>{intentLabel(order.intent)}</span>
                      {effectiveProvider ? (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--ink)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={providerIconSrc(effectiveProvider)}
                              alt=""
                              width={12}
                              height={12}
                              className="h-3 w-3 object-contain"
                            />
                            {effectiveProvider === "claude-code"
                              ? "Claude Code"
                              : effectiveProvider === "antigravity"
                                ? "Antigravity"
                                : effectiveProvider === "codex"
                                  ? "Codex"
                                  : "Cursor"}
                          </span>
                        </>
                      ) : null}
                      {modelFocusLabel ? (
                        <>
                          <span>·</span>
                          <span
                            className="inline-flex items-center gap-1 font-medium text-[var(--ink)]"
                            title="Modelo e nível (effort) do agente ativo"
                          >
                            {modelBrandIconSrc(modelSelection?.id) ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={modelBrandIconSrc(modelSelection?.id)!}
                                alt=""
                                width={12}
                                height={12}
                                className="h-3 w-3 object-contain"
                              />
                            ) : null}
                            {modelFocusLabel}
                          </span>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>{sourceLabel(order.source)}</span>
                      <span>·</span>
                      <span>{shortTime(order.createdAt)}</span>
                      {order.agentId ? (
                        <>
                          <span>·</span>
                          <span className="text-[#0b6f66]">
                            sessão Cursor ligada
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === "running" ? (
                      <button
                        type="button"
                        onClick={() => void onStop()}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        className="inline-flex items-center gap-2 rounded-full border border-[#b42318]/35 bg-[#b42318]/08 px-4 py-2 text-sm font-medium text-[#8a1c14] transition hover:bg-[#b42318]/12 disabled:opacity-45"
                      >
                        {busy ? (
                          <LoadingLabel loading loadingText="Parando…">
                            Parar
                          </LoadingLabel>
                        ) : (
                          <>
                            <span
                              aria-hidden
                              className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#8a1c14]"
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
                        className="inline-flex items-center gap-2 rounded-full bg-[var(--ink)] px-4 py-2 text-sm font-medium text-[#f3f2ee] transition hover:bg-[#2a2a2a] disabled:opacity-45"
                        title="Reenvia este mesmo pedido (texto e anexos) sem digitar de novo"
                      >
                        <LoadingLabel loading={busy} loadingText="Reenviando…">
                          <>
                            <svg
                              aria-hidden
                              viewBox="0 0 16 16"
                              className="h-3.5 w-3.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                            >
                              <path d="M3 8a5 5 0 0 1 8.9-3.1M13 3v3.2H9.8" />
                              <path d="M13 8a5 5 0 0 1-8.9 3.1M3 13v-3.2h3.2" />
                            </svg>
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
                        className="inline-flex items-center gap-2 rounded-full border border-[#111]/22 bg-white/80 px-4 py-2 text-sm font-medium text-[var(--ink)] transition hover:border-[#111]/45 hover:bg-white disabled:opacity-45"
                        title="Restaura o código ao estado de antes deste pedido"
                      >
                        <LoadingLabel loading={busy} loadingText="Desfazendo…">
                          <>
                            <svg
                              aria-hidden
                              viewBox="0 0 16 16"
                              className="h-3.5 w-3.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                            >
                              <path d="M3.5 7.5H11a3 3 0 0 1 0 6H8" />
                              <path d="M6 4.5 3.5 7.5 6 10.5" />
                            </svg>
                            Desfazer
                          </>
                        </LoadingLabel>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
                <div className="flex w-full max-w-none flex-col gap-3">
                  {order.message &&
                  order.status !== "rejected" &&
                  order.status !== "running" ? (
                    <p className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2.5 text-sm leading-relaxed text-[var(--muted)]">
                      {order.message}
                    </p>
                  ) : null}

                  <OrderOutcomeHint order={order} />

                  {order.status === "needs_confirmation" ? (
                    <div className="space-y-3 rounded-2xl border border-[#111]/14 bg-[var(--paper)] p-3 sm:p-4">
                      <p className="text-sm font-medium text-[var(--ink)]">
                        Decisão necessária
                      </p>
                      <p className="text-sm leading-relaxed text-[var(--ink)]">
                        {order.confirmationPrompt ?? "Confirma este pedido?"}
                      </p>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-[var(--muted)]">
                          Projeto
                        </span>
                        <select
                          value={confirmProjectSlug}
                          onChange={(event) =>
                            setConfirmProjectSlug(event.target.value)
                          }
                          disabled={busy || projects.length === 0}
                          className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[#111]/45"
                        >
                          <option value="">
                            {projects.length
                              ? "Selecione o projeto…"
                              : "Nenhum projeto cadastrado"}
                          </option>
                          {projects.map((project) => (
                            <option key={project.id} value={project.slug}>
                              {project.name}
                              {session?.activeProjectSlug === project.slug
                                ? " (ativo)"
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => void onConfirm()}
                          disabled={busy || !confirmProjectSlug}
                          aria-busy={busy || undefined}
                          className="rounded-full bg-[var(--ink)] px-5 py-2.5 text-sm font-medium text-[#f3f2ee] transition hover:bg-[#2a2a2a] disabled:opacity-45"
                        >
                          <LoadingLabel
                            loading={busy}
                            loadingText="Confirmando…"
                          >
                            Confirmar e seguir
                          </LoadingLabel>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onReject()}
                          disabled={busy}
                          aria-busy={busy || undefined}
                          className="rounded-full border border-[#111]/25 px-5 py-2.5 text-sm font-medium transition hover:border-[#111]/55 disabled:opacity-45"
                        >
                          <LoadingLabel loading={busy} loadingText="Recusando…">
                            Recusar
                          </LoadingLabel>
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <dl className="grid gap-2.5 rounded-2xl border border-[var(--line)] bg-white/80 p-3 text-sm sm:grid-cols-2 sm:p-3.5">
                    <div>
                      <dt className="text-xs text-[var(--muted)]">Projeto</dt>
                      <dd className="mt-0.5 font-medium">
                        {order.projectSlug ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--muted)]">Intenção</dt>
                      <dd className="mt-0.5 font-medium">
                        {intentLabel(order.intent)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--muted)]">
                        Alto impacto
                      </dt>
                      <dd className="mt-0.5 font-medium">
                        {order.highImpact ? "sim — exige confirmação" : "não"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--muted)]">Confiança</dt>
                      <dd className="mt-0.5 font-medium">
                        {Math.round((order.confidence ?? 0) * 100)}%
                      </dd>
                    </div>
                  </dl>

                  {order.agentSummary ? (
                    <article className="rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-3 sm:p-3.5">
                      <header className="mb-2.5 flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold tracking-tight">
                          Resultado do agente
                        </h3>
                        <div className="flex items-center gap-2">
                          {order.agentRunId ? (
                            <span className="font-[family-name:var(--font-mono)] text-[10px] text-[#111]/45">
                              run {order.agentRunId.slice(0, 8)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void copyAgentSummary()}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-white/70 text-[var(--ink)] transition hover:border-[#111]/35 hover:bg-white"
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
                      {order.agentUsage ? (
                        <div className="mb-2.5">
                          <AgentUsagePanel usage={order.agentUsage} />
                        </div>
                      ) : null}
                      <AgentMarkdown content={order.agentSummary} />
                    </article>
                  ) : order.status === "running" ? (
                    <AgentRunningPanel order={order} />
                  ) : null}

                  {order.status === "done" &&
                  (order.followUps?.length ?? 0) > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted)]">
                        Próximos passos
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        {order.followUps!.map((step) => (
                          <button
                            key={`${step.label}:${step.utterance}`}
                            type="button"
                            disabled={busy}
                            aria-busy={busy || undefined}
                            onClick={() =>
                              void submitUtterance(step.utterance, "text")
                            }
                            className={`rounded-xl border px-4 py-2.5 text-left text-sm font-medium transition disabled:opacity-50 ${
                              step.recommended
                                ? "border-[var(--ink)]/40 bg-[var(--ink)] text-white hover:bg-[var(--ink)]/90"
                                : "border-[var(--line)] bg-white text-[var(--ink)] hover:border-[var(--ink)]/35 hover:bg-[var(--paper)]"
                            }`}
                          >
                            <span className="flex flex-wrap items-center gap-2">
                              <LoadingLabel
                                loading={busy}
                                loadingText="Enviando…"
                              >
                                {step.label}
                              </LoadingLabel>
                              {step.recommended && !busy ? (
                                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/75">
                                  Recomendado
                                </span>
                              ) : null}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {order.status === "done" && order.projectSlug ? (
                    <p className="text-xs leading-relaxed text-[var(--muted)]">
                      Próximos pedidos sem citar o projeto usam{" "}
                      <strong className="font-medium text-[var(--ink)]">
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
      </div>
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
