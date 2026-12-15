import { FormEvent, useEffect, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import {
  activateWorkSession,
  createBlankProject,
  cloneProject,
  createProject,
  createWorkSession,
  listAgentBackends,
  listProjects,
  listWorkSessions,
  updateAgentBackendConfig,
  type AgentBackendId,
  type AgentBackendStatus,
  type Project,
} from "@/lib/api";
import { canPickDirectory, pickDirectory } from "@/lib/pick-directory";
import {
  brandIconClassName,
  providerIconSrc,
} from "@/ask/agent-icons";
import { LoadingLabel } from "@/ask/loading-ui";
import { ThinkingOrbs } from "@/ask/panel-thinking-orbs";
import { GlassFolder } from "@/components/glass-folder";
import { markOnboardingCompleted } from "./storage";

function IconLocalFolder({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
    </svg>
  );
}

function IconGitClone({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="6" cy="18" r="2.2" />
      <circle cx="18" cy="18" r="2.2" />
      <path d="M6 8.2v7.6M6 12h8.5a3.5 3.5 0 0 1 3.5 3.5V15.8" />
    </svg>
  );
}

function IconEmptyProject({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M8 3.5h5.2L19 9.3V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 7 19V5A1.5 1.5 0 0 1 8.5 3.5H8Z" />
      <path d="M13 3.5V9h5.5" />
      <path d="M12 13v5M9.5 15.5h5" />
    </svg>
  );
}

type Step = "splash" | "agents" | "repo";

const OPEN_PROJECT_TABS_KEY = "desk.openProjectTabs";

function ensureProjectTab(slug: string) {
  try {
    const raw = localStorage.getItem(OPEN_PROJECT_TABS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const tabs = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
    if (!tabs.includes(slug)) {
      localStorage.setItem(
        OPEN_PROJECT_TABS_KEY,
        JSON.stringify([...tabs, slug]),
      );
    }
  } catch {
    // ignore
  }
}

async function activateProject(slug: string) {
  const listed = await listWorkSessions(slug);
  if (listed.length > 0) {
    await activateWorkSession(listed[listed.length - 1]!.id);
  } else {
    await createWorkSession({ projectSlug: slug });
  }
  ensureProjectTab(slug);
}

export function OnboardingFlow({ onFinished }: { onFinished: () => void }) {
  const [step, setStep] = useState<Step>("splash");
  const [agentsBusy, setAgentsBusy] = useState(true);

  function finish() {
    markOnboardingCompleted();
    onFinished();
  }

  const stepIndex = step === "splash" ? 1 : step === "agents" ? 2 : 3;
  const footerPrimary =
    step === "splash"
      ? { label: "Continuar", onClick: () => setStep("agents") }
      : step === "agents"
        ? {
            label: agentsBusy ? "Aguarde…" : "Continuar",
            onClick: () => setStep("repo"),
            disabled: agentsBusy,
          }
        : undefined;

  return (
    <main className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-transparent text-fg">
      <header className="desk-titlebar desk-titlebar-row relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-line/70 bg-surface/75 px-2 backdrop-blur-xl sm:px-3">
        <div className="desk-no-drag flex items-center gap-2">
          <BrandLogo className="h-7 w-8" />
          <span className="hidden text-xs font-medium text-fg-muted sm:inline">
            Primeiros passos
          </span>
        </div>
        <div className="desk-no-drag flex h-full items-center gap-1">
          <button
            type="button"
            onClick={finish}
            className="rounded-md px-2 py-1 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
          >
            Pular e ir ao Ask
          </button>
          <ThemeToggle />
          <WindowChrome />
        </div>
      </header>

      <div className="relative z-0 flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-hidden pb-20">
          {step === "splash" ? (
            <SplashStep onContinue={() => setStep("agents")} />
          ) : null}
          {step === "agents" ? (
            <AgentsStep onBusyChange={setAgentsBusy} />
          ) : null}
          {step === "repo" ? <RepoStep onContinue={finish} /> : null}
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-6 pb-8 sm:px-10">
          <div className="pointer-events-auto">
            <StepFooter
              stepIndex={stepIndex}
              onSkip={finish}
              primary={footerPrimary}
            />
          </div>
        </div>
      </div>
    </main>
  );
}

function StepFooter({
  stepIndex,
  onSkip,
  primary,
}: {
  stepIndex: number;
  onSkip: () => void;
  primary?: { label: string; onClick: () => void; disabled?: boolean };
}) {
  return (
    <div className="flex w-full items-center justify-between gap-3">
      <p className="text-[11px] tabular-nums text-fg/40">
        {stepIndex} / 3
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onSkip}
          className="rounded-lg px-3 py-2 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
        >
          Pular
        </button>
        {primary ? (
          <button
            type="button"
            disabled={primary.disabled}
            onClick={primary.onClick}
            className="ui-btn ui-btn-primary ui-btn-sm disabled:opacity-45"
          >
            {primary.label}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SplashStep({ onContinue }: { onContinue: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(() => onContinue(), 2200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only splash
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center px-6">
      <div
        className="onboard-splash flex items-center justify-center"
        role="status"
        aria-live="polite"
        aria-label="Carregando"
      >
        <ThinkingOrbs
          state="thinking"
          size={96}
          tone="current"
          interactive={false}
          label="Carregando"
          className="text-fg"
        />
      </div>
    </div>
  );
}

type AgentUiStatus = {
  kind: "checking" | "ready" | "needs_auth" | "missing";
  badge: string;
  hint: string;
};

function agentUiStatus(
  backend: AgentBackendStatus,
  isChecking: boolean,
): AgentUiStatus {
  if (isChecking) {
    return { kind: "checking", badge: "Verificando", hint: "" };
  }
  if (backend.ready) {
    return {
      kind: "ready",
      badge: "Pronto",
      hint: "Pronto para usar na mesa",
    };
  }
  if (backend.installed) {
    return {
      kind: "needs_auth",
      badge: "Falta login",
      hint:
        backend.authMode === "apiKey"
          ? "Informe a API key para ativar"
          : "Faça login ou ajuste a configuração",
    };
  }
  return {
    kind: "missing",
    badge: "Não instalado",
    hint:
      backend.authMode === "apiKey"
        ? "Adicione a API key para usar este agente"
        : "Instale o CLI ou indique o caminho do executável",
  };
}

function AgentsStep({
  onBusyChange,
}: {
  onBusyChange: (busy: boolean) => void;
}) {
  const [backends, setBackends] = useState<AgentBackendStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(0);
  const [checking, setChecking] = useState(true);
  const [configuringId, setConfiguringId] = useState<AgentBackendId | null>(
    null,
  );
  const [binPath, setBinPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange(loading || checking);
  }, [loading, checking, onBusyChange]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const payload = await listAgentBackends({ fresh: true });
        if (!cancelled) setBackends(payload.backends);
      } catch {
        if (!cancelled) setError("Não foi possível listar os agentes.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (loading) return;
    if (backends.length === 0) {
      setChecking(false);
      setRevealed(0);
      return;
    }
    setRevealed(0);
    setChecking(true);
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setRevealed(i);
      if (i >= backends.length) {
        window.clearInterval(id);
        setChecking(false);
      }
    }, 480);
    return () => window.clearInterval(id);
  }, [loading, backends.length]);

  const configuring =
    backends.find((b) => b.id === configuringId) ?? null;

  useEffect(() => {
    if (!configuring) return;
    setBinPath(configuring.configuredBinPath ?? "");
    setApiKey("");
    setError(null);
  }, [configuring]);

  async function onSaveConfig(event: FormEvent) {
    event.preventDefault();
    if (!configuring) return;
    setSaving(true);
    setError(null);
    try {
      const body: {
        binPath?: string | null;
        apiKey?: string | null;
      } = {};
      if (configuring.authMode === "cli") {
        body.binPath = binPath.trim() || null;
      }
      if (configuring.authMode === "apiKey" && apiKey.trim()) {
        body.apiKey = apiKey.trim();
      }
      await updateAgentBackendConfig(configuring.id, body);
      setConfiguringId(null);
      const payload = await listAgentBackends({ fresh: true });
      setBackends(payload.backends);
      setRevealed(payload.backends.length);
      setChecking(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar configuração",
      );
    } finally {
      setSaving(false);
    }
  }

  const readyCount = backends.filter((b) => b.ready).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-6 py-8 sm:px-10">
        <div className="shrink-0 space-y-2 text-center sm:text-left">
          <h2 className="text-2xl font-semibold tracking-tight">
            Seus agentes
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-fg-muted">
            Escolha quais executores ficam prontos nesta máquina. Você pode
            configurar depois — nenhum é obrigatório para continuar.
          </p>
          {!loading && backends.length > 0 && !checking ? (
            <p className="text-xs text-fg/45">
              {readyCount} de {backends.length} prontos
            </p>
          ) : null}
        </div>

        <div className="mt-6 min-h-0 flex-1 overflow-y-auto pb-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
              <ThinkingOrbs
                state="thinking"
                size={28}
                tone="current"
                interactive={false}
                label="Verificando"
              />
              <span>Verificando agentes…</span>
            </div>
          ) : (
            <ul className="overflow-hidden rounded-2xl border border-line/80 bg-surface/40">
              {backends.map((backend, index) => {
                const isChecking = checking && index === revealed;
                const pending = checking && index > revealed;
                const status = agentUiStatus(
                  backend,
                  isChecking || pending,
                );
                const icon = providerIconSrc(backend.id);
                const isOpen = configuringId === backend.id;
                const canConfigure = !pending && !isChecking && !backend.ready;

                return (
                  <li
                    key={backend.id}
                    className={`onboard-agent-row border-b border-line/60 last:border-b-0 ${
                      pending ? "opacity-45" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5">
                      <span
                        aria-hidden
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          status.kind === "ready"
                            ? "bg-success/10"
                            : status.kind === "checking"
                              ? "bg-subtle"
                              : "bg-warning/10"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={icon}
                          alt=""
                          className={`h-5 w-5 ${brandIconClassName(icon)}`}
                        />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium">
                            {backend.label}
                          </p>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              status.kind === "ready"
                                ? "bg-success/12 text-success"
                                : status.kind === "checking"
                                  ? "bg-fg/6 text-fg-muted"
                                  : status.kind === "needs_auth"
                                    ? "bg-warning/14 text-warning"
                                    : "bg-fg/8 text-fg-muted"
                            }`}
                          >
                            <span
                              aria-hidden
                              className={`h-1.5 w-1.5 rounded-full ${
                                status.kind === "ready"
                                  ? "bg-success"
                                  : status.kind === "checking"
                                    ? "animate-pulse bg-fg/35"
                                    : status.kind === "needs_auth"
                                      ? "bg-warning"
                                      : "bg-fg/35"
                              }`}
                            />
                            {status.badge}
                          </span>
                        </div>
                        {status.hint ? (
                          <p className="mt-0.5 truncate text-xs text-fg-muted">
                            {status.hint}
                          </p>
                        ) : isChecking ? (
                          <p className="mt-0.5 text-xs text-fg-muted">
                            Checando instalação…
                          </p>
                        ) : null}
                      </div>

                      {canConfigure ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfiguringId(isOpen ? null : backend.id)
                          }
                          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                            isOpen
                              ? "bg-subtle text-fg"
                              : "bg-fg text-on-fg hover:bg-fg/85"
                          }`}
                        >
                          {isOpen ? "Fechar" : "Configurar"}
                        </button>
                      ) : status.kind === "ready" ? (
                        <span
                          aria-hidden
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 16 16"
                            fill="none"
                          >
                            <path
                              d="M3.5 8.5 6.5 11.5 12.5 4.5"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </span>
                      ) : null}
                    </div>

                    {isOpen ? (
                      <form
                        onSubmit={(e) => void onSaveConfig(e)}
                        className="space-y-3 border-t border-line/60 bg-subtle/40 px-4 py-4 sm:px-5"
                      >
                        {backend.authMode === "cli" ? (
                          <label className="block text-left text-xs">
                            <span className="font-medium text-fg-muted">
                              Caminho do executável
                            </span>
                            <input
                              value={binPath}
                              onChange={(e) => setBinPath(e.target.value)}
                              className="ui-field mt-1.5 w-full"
                              placeholder={
                                backend.defaultBin
                                  ? `ex.: ${backend.defaultBin}`
                                  : "Caminho ou nome do comando"
                              }
                              disabled={saving}
                            />
                          </label>
                        ) : null}
                        {backend.authMode === "apiKey" ? (
                          <label className="block text-left text-xs">
                            <span className="font-medium text-fg-muted">
                              API key
                              {backend.apiKeyConfigured
                                ? ` · atual ${backend.apiKeyMasked ?? "••••"}`
                                : ""}
                            </span>
                            <input
                              type="password"
                              value={apiKey}
                              onChange={(e) => setApiKey(e.target.value)}
                              className="ui-field mt-1.5 w-full"
                              placeholder="Cole a chave"
                              disabled={saving}
                              autoComplete="off"
                            />
                          </label>
                        ) : null}
                        {backend.installSteps.length > 0 ? (
                          <div className="rounded-xl border border-line/60 bg-surface/50 px-3 py-2.5">
                            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg/40">
                              Como instalar
                            </p>
                            <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-fg-muted">
                              {backend.installSteps.slice(0, 3).map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={saving}
                            className="ui-btn ui-btn-primary ui-btn-sm disabled:opacity-45"
                          >
                            <LoadingLabel
                              loading={saving}
                              loadingText="Salvando…"
                            >
                              Salvar
                            </LoadingLabel>
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setConfiguringId(null)}
                            className="ui-btn ui-btn-ghost ui-btn-sm"
                          >
                            Cancelar
                          </button>
                          {backend.docsUrl ? (
                            <a
                              href={backend.docsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="ui-btn ui-btn-ghost ui-btn-sm"
                            >
                              Documentação
                            </a>
                          ) : null}
                        </div>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {error ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RepoStep({ onContinue }: { onContinue: () => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"clone" | "blank" | null>(null);
  const [name, setName] = useState("");
  const [parentPath, setParentPath] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const folderPicker = canPickDirectory();

  useEffect(() => {
    void listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  async function finishWithProject(project: Project) {
    await activateProject(project.slug);
    onContinue();
  }

  async function onOpenFolder() {
    setError(null);
    setBusy("open");
    try {
      if (!folderPicker) {
        setError("Abrir pasta só está disponível no app desktop.");
        return;
      }
      const picked = await pickDirectory();
      if (!picked) return;
      const created = await createProject({
        name: picked.name,
        speakableAlias: picked.name.replace(/[-_]+/g, " "),
        localPath: picked.path,
      });
      await finishWithProject(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao abrir pasta");
    } finally {
      setBusy(null);
    }
  }

  async function onPickParent() {
    try {
      const picked = await pickDirectory();
      if (picked) setParentPath(picked.path);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao escolher pasta",
      );
    }
  }

  async function onSubmitForm(event: FormEvent) {
    event.preventDefault();
    if (!mode) return;
    setError(null);
    setBusy(mode);
    try {
      if (!parentPath.trim()) {
        setError("Escolha a pasta pai");
        return;
      }
      if (mode === "blank") {
        if (!name.trim()) {
          setError("Nome é obrigatório");
          return;
        }
        const created = await createBlankProject({
          name: name.trim(),
          parentPath: parentPath.trim(),
        });
        await finishWithProject(created);
        return;
      }
      if (!repoUrl.trim()) {
        setError("URL do repositório é obrigatória");
        return;
      }
      const created = await cloneProject({
        repoUrl: repoUrl.trim(),
        parentPath: parentPath.trim(),
        name: name.trim() || undefined,
      });
      await finishWithProject(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao preparar projeto",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-6 py-8 sm:px-10">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-7 pb-2">
        <div className="space-y-2 text-center">
          <h2 className="text-2xl font-semibold tracking-tight">
            Seu repositório
          </h2>
          <p className="mx-auto max-w-xl text-sm leading-relaxed text-fg-muted">
            Escolha como começar: pasta local, clone git ou projeto vazio. Pode
            pular e abrir depois no Ask.
          </p>
        </div>

        {!mode ? (
          <div className="flex flex-wrap items-start justify-center gap-4 sm:gap-6">
            <GlassFolder
              label="Pasta local"
              meta="Diretório no PC"
              tone="dark"
              art="aurora"
              icon={<IconLocalFolder />}
              files={[
                { name: "src" },
                { name: "package.json" },
                { name: "README" },
              ]}
              action="none"
              width={156}
              appearDelay={0}
              disabled={Boolean(busy)}
              onSelect={() => void onOpenFolder()}
            />
            <GlassFolder
              label="Clonar git"
              meta="Repositório remoto"
              tone="dark"
              art="verdant"
              icon={<IconGitClone />}
              files={[
                { name: ".git" },
                { name: "main" },
                { name: "origin" },
              ]}
              action="none"
              width={156}
              appearDelay={90}
              disabled={Boolean(busy)}
              onSelect={() => {
                setError(null);
                setMode("clone");
              }}
            />
            <GlassFolder
              label="Projeto vazio"
              meta="Empty"
              tone="dark"
              art="glacier"
              icon={<IconEmptyProject />}
              files={[]}
              action="none"
              width={156}
              appearDelay={180}
              disabled={Boolean(busy)}
              onSelect={() => {
                setError(null);
                setMode("blank");
              }}
            />
          </div>
        ) : (
          <form
            onSubmit={(e) => void onSubmitForm(e)}
            className="mx-auto w-full max-w-md space-y-4 rounded-2xl border border-line/70 bg-surface/55 p-5 shadow-card backdrop-blur-xl sm:p-6"
          >
            <div className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  mode === "clone"
                    ? "bg-success/12 text-success"
                    : "bg-fg/8 text-fg-muted"
                }`}
              >
                {mode === "clone" ? (
                  <IconGitClone className="h-4 w-4" />
                ) : (
                  <IconEmptyProject className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-base font-semibold tracking-tight">
                  {mode === "clone"
                    ? "Clonar repositório"
                    : "Projeto em branco"}
                </h3>
                <p className="text-xs leading-relaxed text-fg-muted">
                  {mode === "clone"
                    ? "Informe a URL e a pasta onde o clone vai ficar."
                    : "Crie uma pasta vazia pronta para solicitações."}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {mode === "blank" || mode === "clone" ? (
                <label className="block text-left text-xs">
                  <span className="font-medium text-fg-muted">Nome</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="ui-field mt-1.5 w-full"
                    disabled={Boolean(busy)}
                    required={mode === "blank"}
                  />
                </label>
              ) : null}
              {mode === "clone" ? (
                <label className="block text-left text-xs">
                  <span className="font-medium text-fg-muted">
                    URL do repositório
                  </span>
                  <input
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    className="ui-field mt-1.5 w-full"
                    placeholder="https://github.com/…"
                    disabled={Boolean(busy)}
                    required
                  />
                </label>
              ) : null}
              <label className="block text-left text-xs">
                <span className="font-medium text-fg-muted">Pasta pai</span>
                <div className="mt-1.5 flex gap-2">
                  <input
                    value={parentPath}
                    onChange={(e) => setParentPath(e.target.value)}
                    className="ui-field min-w-0 flex-1"
                    disabled={Boolean(busy)}
                    required
                  />
                  {folderPicker ? (
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void onPickParent()}
                      className="ui-btn ui-btn-secondary ui-btn-sm shrink-0"
                    >
                      Escolher
                    </button>
                  ) : null}
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-4">
              <button
                type="submit"
                disabled={Boolean(busy)}
                className="ui-btn ui-btn-primary ui-btn-sm disabled:opacity-45"
              >
                <LoadingLabel
                  loading={Boolean(busy)}
                  loadingText="Preparando…"
                >
                  Continuar
                </LoadingLabel>
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setMode(null);
                  setError(null);
                }}
                className="ui-btn ui-btn-ghost ui-btn-sm"
              >
                Voltar
              </button>
            </div>
          </form>
        )}

        {projects.length > 0 && !mode ? (
          <div className="mx-auto w-full max-w-2xl">
            <p className="mb-2 text-center text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
              Já cadastrados
            </p>
            <ul className="max-h-[min(42vh,20rem)] min-h-48 space-y-2 overflow-y-auto">
              {projects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      void (async () => {
                        setError(null);
                        setBusy(`use:${project.id}`);
                        try {
                          await finishWithProject(project);
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : "Falha ao ativar projeto",
                          );
                        } finally {
                          setBusy(null);
                        }
                      })();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-line/60 bg-surface/35 px-4 py-3.5 text-left transition hover:border-fg/25 hover:bg-[var(--glass-hover)] disabled:opacity-45"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-subtle text-fg-muted">
                      <IconLocalFolder />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {project.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-fg-muted">
                        {project.localPath || project.speakableAlias}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-fg-muted">
                      Usar
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-center text-sm text-danger">
            {error}
          </p>
        ) : null}

        {busy === "open" ? (
          <p className="text-center text-xs text-fg-muted">
            <LoadingLabel loading loadingText="Abrindo pasta…">
              Abrindo
            </LoadingLabel>
          </p>
        ) : null}
      </div>
    </div>
  );
}
