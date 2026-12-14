import { FormEvent, useEffect, useId, useRef, useState } from "react";
import type { AgentBackendId, AgentBackendStatus } from "@/lib/api";
import { updateAgentBackendConfig } from "@/lib/api";
import { brandIconClassName, providerIconSrc } from "./agent-icons";
import { LoadingLabel } from "./loading-ui";

export function ProviderPicker({
  backends,
  selectedId,
  disabled,
  refreshing,
  onChange,
  onRefresh,
  onLogin,
}: {
  backends: AgentBackendStatus[];
  selectedId: AgentBackendId | null;
  disabled?: boolean;
  /** true enquanto GET /agent/backends?fresh=1 está em voo */
  refreshing?: boolean;
  onChange: (next: AgentBackendId) => void;
  onRefresh?: () => void | Promise<void>;
  /** Dispara login CLI direto. `popup` preserva gesto do clique (anti-bloqueio). */
  onLogin?: (
    backend: AgentBackendStatus,
    opts?: { popup: Window | null },
  ) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [configuringId, setConfiguringId] = useState<AgentBackendId | null>(
    null,
  );
  const [binPath, setBinPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [loggingInId, setLoggingInId] = useState<AgentBackendId | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [localRefreshing, setLocalRefreshing] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();
  const busyRefreshing = Boolean(refreshing) || localRefreshing;

  const selected =
    backends.find((item) => item.id === selectedId) ??
    backends.find((item) => item.id === "cursor") ??
    backends[0] ??
    null;

  const configuring =
    backends.find((item) => item.id === configuringId) ?? null;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setConfiguringId(null);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setConfiguringId(null);
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const needsAuthWatch = backends.some((item) => !item.ready);

  // Enquanto o seletor está aberto e falta login/bin, re-sonda periodicamente
  // (login no terminal / OAuth em outra janela / pós-config).
  useEffect(() => {
    if (!open || !needsAuthWatch || !onRefreshRef.current) return;
    onRefreshRef.current();
    const timer = window.setInterval(() => {
      onRefreshRef.current?.();
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [open, needsAuthWatch]);

  useEffect(() => {
    if (!configuring) return;
    setBinPath(configuring.configuredBinPath ?? "");
    setApiKey("");
    setConfigError(null);
  }, [configuring]);

  if (!selected) return null;

  async function onSaveConfig(event: FormEvent) {
    event.preventDefault();
    if (!configuring) return;
    setSaving(true);
    setConfigError(null);
    try {
      const body: {
        binPath?: string | null;
        apiKey?: string | null;
        clearApiKey?: boolean;
      } = {};
      if (configuring.authMode === "cli") {
        body.binPath = binPath.trim() || null;
      }
      if (configuring.authMode === "apiKey") {
        if (apiKey.trim()) body.apiKey = apiKey.trim();
      }
      await updateAgentBackendConfig(configuring.id, body);
      setConfiguringId(null);
      onRefresh?.();
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : "Falha ao salvar configuração",
      );
    } finally {
      setSaving(false);
    }
  }

  async function onClearApiKey() {
    if (!configuring) return;
    setSaving(true);
    setConfigError(null);
    try {
      await updateAgentBackendConfig(configuring.id, { clearApiKey: true });
      setApiKey("");
      onRefresh?.();
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : "Falha ao limpar a key",
      );
    } finally {
      setSaving(false);
    }
  }

  async function onClickLogin(backend: AgentBackendStatus) {
    const action = backend.loginAction;
    if (!action) return;
    if (action.kind === "external") {
      window.open(action.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (!onLogin) return;
    // Abre já no gesto do clique — senão o browser bloqueia depois do await.
    const popup = window.open("about:blank", "_blank");
    setLoggingInId(backend.id);
    setConfigError(null);
    try {
      onChange(backend.id);
      await onLogin(backend, { popup });
      setOpen(false);
      setConfiguringId(null);
    } catch (err) {
      try {
        popup?.close();
      } catch {
        // ignore
      }
      setConfigError(
        err instanceof Error ? err.message : "Falha ao iniciar login",
      );
    } finally {
      setLoggingInId(null);
    }
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex items-center gap-1.5 ui-chip transition disabled:opacity-45 ${
          open
            ? selected.ready
              ? "ui-chip-open"
              : "border-warning/55 bg-warning/14 text-warning"
            : selected.ready
              ? "ui-chip-idle"
              : "border-warning/35 bg-warning/10 text-warning hover:border-warning/55"
        }`}
        title={
          selected.ready
            ? "Agente configurado e pronto para uso"
            : selected.installed
              ? (selected.detail ?? "CLI instalado — falta login")
              : (selected.detail ?? "Provider precisa de configuração")
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={providerIconSrc(selected.id)}
          alt=""
          width={14}
          height={14}
          className={`h-3.5 w-3.5 shrink-0 ${brandIconClassName(providerIconSrc(selected.id))}`}
        />
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full ${
            selected.ready ? "bg-success" : "bg-warning"
          }`}
        />
        {selected.label}
        {!selected.ready ? " · configurar" : ""}
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Agentes"
          className="absolute left-0 top-[calc(100%+0.5rem)] z-[60] w-[min(22rem,calc(100vw-2rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden ui-popover"
        >
          <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
              Agentes
            </p>
            {onRefresh ? (
              <button
                type="button"
                disabled={busyRefreshing}
                className="rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-55"
                onMouseDown={(event) => {
                  // Evita o handler de “click fora” fechar o popover no meio do refresh.
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (busyRefreshing) return;
                  setLocalRefreshing(true);
                  void Promise.resolve(onRefresh()).finally(() => {
                    setLocalRefreshing(false);
                  });
                }}
              >
                {busyRefreshing ? "Atualizando…" : "Atualizar"}
              </button>
            ) : null}
          </div>

          <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto px-2 pb-2 pt-1">
            {backends.map((backend) => {
              const active = backend.id === selected.id;
              const isConfiguring = configuringId === backend.id;
              const readyCopy = "Configurado e pronto para uso";
              const missingDetail =
                backend.detail?.trim() ||
                backend.loginHint?.trim() ||
                null;
              const missingLabel = backend.installed
                ? "faltando login"
                : "faltando";

              return (
                <li key={backend.id}>
                  <div
                    className={`ui-menu-item transition duration-150 ${
                      active ? "ring-1 ring-fg/15" : ""
                    }`}
                    data-selected={active ? "true" : undefined}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className="flex w-full items-start gap-3 px-3 pt-3 text-left"
                      onClick={() => {
                        onChange(backend.id);
                        setOpen(true);
                      }}
                    >
                      <span
                        aria-hidden
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          backend.ready ? "bg-fg/6" : "bg-warning/10"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={providerIconSrc(backend.id)}
                          alt=""
                          width={20}
                          height={20}
                          className={`h-5 w-5 ${brandIconClassName(providerIconSrc(backend.id))}`}
                        />
                      </span>

                      <span className="min-w-0 flex-1 pb-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-fg">
                            {backend.label}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              backend.ready
                                ? "bg-success/12 text-success"
                                : "bg-warning/14 text-warning"
                            }`}
                          >
                            <span
                              aria-hidden
                              className={`h-1.5 w-1.5 rounded-full ${
                                backend.ready ? "bg-success" : "bg-warning"
                              }`}
                            />
                            {backend.ready ? "pronto" : missingLabel}
                          </span>
                        </span>

                        {backend.ready ? (
                          <span className="mt-1 block text-[12px] leading-snug text-fg-muted">
                            {readyCopy}
                          </span>
                        ) : (
                          <span className="mt-1 block text-[12px] leading-snug text-fg-muted">
                            {missingDetail || backend.summary}
                          </span>
                        )}

                        {active ? (
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-fg/45">
                            <span
                              aria-hidden
                              className="inline-block h-1 w-1 rounded-full bg-fg/45"
                            />
                            Em uso
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {!backend.ready && backend.installSteps.length > 0 ? (
                      <div className="mx-3 mb-1 space-y-1.5 rounded-lg bg-warning/8 px-2.5 py-2">
                        <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-fg/75">
                          {backend.installSteps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ) : null}

                    <div className="flex items-center gap-2 px-3 pb-2.5 pt-1">
                      {backend.authMode !== "none" ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {backend.loginAction ? (
                            backend.loginAction.kind === "external" ? (
                              <a
                                href={backend.loginAction.url}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-full bg-fg px-2.5 py-1 text-[11px] font-medium text-on-fg transition hover:opacity-90"
                                onClick={(event) => event.stopPropagation()}
                              >
                                {backend.loginAction.label}
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  disabled || loggingInId === backend.id
                                }
                                className="rounded-full bg-fg px-2.5 py-1 text-[11px] font-medium text-on-fg transition hover:opacity-90 disabled:opacity-45"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void onClickLogin(backend);
                                }}
                              >
                                <LoadingLabel
                                  loading={loggingInId === backend.id}
                                  loadingText="No navegador…"
                                >
                                  {backend.loginAction.label}
                                </LoadingLabel>
                              </button>
                            )
                          ) : null}
                          <button
                            type="button"
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                              isConfiguring
                                ? "bg-fg/8 text-fg"
                                : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                            }`}
                            onClick={(event) => {
                              event.stopPropagation();
                              setConfiguringId(
                                isConfiguring ? null : backend.id,
                              );
                            }}
                          >
                            {isConfiguring ? "Fechar" : "Configurar"}
                          </button>
                          <a
                            href={backend.docsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
                            onClick={(event) => event.stopPropagation()}
                          >
                            Docs
                          </a>
                        </div>
                      ) : (
                        <span className="px-1 text-[11px] text-fg/35">
                          Sem configuração
                        </span>
                      )}
                    </div>

                    {isConfiguring && configuring ? (
                      <form
                        className="mx-2 mb-2 space-y-2.5 rounded-xl border border-line bg-subtle p-3"
                        onSubmit={(event) => void onSaveConfig(event)}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {configuring.authMode === "apiKey" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-fg/45">
                                API key
                              </span>
                              <input
                                type="password"
                                value={apiKey}
                                onChange={(event) =>
                                  setApiKey(event.target.value)
                                }
                                placeholder={
                                  configuring.apiKeyMasked
                                    ? `Atual: ${configuring.apiKeyMasked}`
                                    : "Cole a key…"
                                }
                                className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs outline-none transition focus:border-fg/35"
                                autoComplete="off"
                              />
                            </label>
                            {configuring.apiKeyConfigured ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void onClearApiKey()}
                                className="text-[11px] text-danger underline-offset-2 hover:underline disabled:opacity-45"
                              >
                                Remover key salva
                              </button>
                            ) : null}
                          </>
                        ) : null}

                        {configuring.authMode === "cli" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-fg/45">
                                Caminho do CLI (opcional)
                              </span>
                              <input
                                type="text"
                                value={binPath}
                                onChange={(event) =>
                                  setBinPath(event.target.value)
                                }
                                placeholder={
                                  configuring.resolvedBin ||
                                  configuring.defaultBin ||
                                  "C:\\caminho\\para\\cli.exe"
                                }
                                className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-[11px] outline-none transition focus:border-fg/35"
                                autoComplete="off"
                              />
                            </label>
                            {configuring.loginHint ? (
                              <p className="text-[11px] leading-relaxed text-fg-muted">
                                {configuring.loginHint}
                              </p>
                            ) : null}
                            {configuring.resolvedBin ? (
                              <p
                                className="truncate font-mono text-[10px] text-fg/45"
                                title={configuring.resolvedBin}
                              >
                                Atual: {configuring.resolvedBin}
                              </p>
                            ) : null}
                          </>
                        ) : null}

                        {configError ? (
                          <p className="text-[11px] text-danger">
                            {configError}
                          </p>
                        ) : null}

                        <button
                          type="submit"
                          disabled={saving}
                          className="rounded-full bg-fg px-3.5 py-1.5 text-[11px] font-medium text-on-fg transition hover:bg-fg/85 disabled:opacity-45"
                        >
                          <LoadingLabel loading={saving} loadingText="Salvando…">
                            Salvar
                          </LoadingLabel>
                        </button>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </span>
  );
}
