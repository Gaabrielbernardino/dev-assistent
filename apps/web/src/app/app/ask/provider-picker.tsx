"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import type { AgentBackendId, AgentBackendStatus } from "@/lib/api";
import { updateAgentBackendConfig } from "@/lib/api";
import { providerIconSrc } from "./agent-icons";
import { LoadingLabel } from "./loading-ui";

export function ProviderPicker({
  backends,
  selectedId,
  disabled,
  onChange,
  onRefresh,
  onLogin,
}: {
  backends: AgentBackendStatus[];
  selectedId: AgentBackendId | null;
  disabled?: boolean;
  onChange: (next: AgentBackendId) => void;
  onRefresh?: () => void;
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
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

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
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition disabled:opacity-45 ${
          open
            ? selected.ready
              ? "border-[#111]/40 bg-white text-[var(--ink)]"
              : "border-[#9a6b16]/55 bg-[#9a6b16]/14 text-[#7a5512]"
            : selected.ready
              ? "border-[#111]/18 bg-white/80 text-[var(--ink)] hover:border-[#111]/40"
              : "border-[#9a6b16]/35 bg-[#9a6b16]/10 text-[#7a5512] hover:border-[#9a6b16]/55"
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
          className="h-3.5 w-3.5 shrink-0 object-contain"
        />
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full ${
            selected.ready ? "bg-[#0b6f66]" : "bg-[#9a6b16]"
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
          className="absolute left-0 top-[calc(100%+0.4rem)] z-30 w-[min(22rem,calc(100vw-2rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[#f4f3ef] shadow-[0_20px_48px_-28px_rgba(17,17,17,0.6)]"
        >
          <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111]/40">
              Agentes
            </p>
            {onRefresh ? (
              <button
                type="button"
                className="rounded-md px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:bg-[#111]/06 hover:text-[var(--ink)]"
                onClick={() => onRefresh()}
              >
                Atualizar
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
                    className={`rounded-xl transition duration-150 ${
                      active
                        ? "bg-white shadow-[0_10px_28px_-20px_rgba(17,17,17,0.55)] ring-1 ring-[#111]/12"
                        : "bg-white/55 hover:bg-white/90 hover:ring-1 hover:ring-[#111]/08"
                    }`}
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
                          backend.ready
                            ? "bg-[#0b6f66]/08"
                            : "bg-[#9a6b16]/10"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={providerIconSrc(backend.id)}
                          alt=""
                          width={20}
                          height={20}
                          className="h-5 w-5 object-contain"
                        />
                      </span>

                      <span className="min-w-0 flex-1 pb-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-[var(--ink)]">
                            {backend.label}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              backend.ready
                                ? "bg-[#0b6f66]/12 text-[#0b6f66]"
                                : "bg-[#9a6b16]/14 text-[#7a5512]"
                            }`}
                          >
                            <span
                              aria-hidden
                              className={`h-1.5 w-1.5 rounded-full ${
                                backend.ready ? "bg-[#0b6f66]" : "bg-[#9a6b16]"
                              }`}
                            />
                            {backend.ready ? "pronto" : missingLabel}
                          </span>
                        </span>

                        {backend.ready ? (
                          <span className="mt-1 block text-[12px] leading-snug text-[#0b6f66]/90">
                            {readyCopy}
                          </span>
                        ) : (
                          <span className="mt-1 block text-[12px] leading-snug text-[var(--muted)]">
                            {missingDetail || backend.summary}
                          </span>
                        )}

                        {active ? (
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[#111]/40">
                            <span
                              aria-hidden
                              className="inline-block h-1 w-1 rounded-full bg-[#0b6f66]"
                            />
                            Em uso
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {!backend.ready && backend.installSteps.length > 0 ? (
                      <div className="mx-3 mb-1 space-y-1.5 rounded-lg bg-[#9a6b16]/08 px-2.5 py-2">
                        <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#111]/75">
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
                                className="rounded-full bg-[#0b6f66] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#095c55]"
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
                                className="rounded-full bg-[#0b6f66] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#095c55] disabled:opacity-45"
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
                                ? "bg-[#111]/08 text-[var(--ink)]"
                                : "text-[var(--muted)] hover:bg-[#111]/06 hover:text-[var(--ink)]"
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
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[#0b6f66] transition hover:bg-[#0b6f66]/08"
                            onClick={(event) => event.stopPropagation()}
                          >
                            Docs
                          </a>
                        </div>
                      ) : (
                        <span className="px-1 text-[11px] text-[#111]/35">
                          Sem configuração
                        </span>
                      )}
                    </div>

                    {isConfiguring && configuring ? (
                      <form
                        className="mx-2 mb-2 space-y-2.5 rounded-xl border border-[var(--line)] bg-[#fafaf7] p-3"
                        onSubmit={(event) => void onSaveConfig(event)}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {configuring.authMode === "apiKey" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#111]/45">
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
                                className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-2 text-xs outline-none transition focus:border-[#111]/35"
                                autoComplete="off"
                              />
                            </label>
                            {configuring.apiKeyConfigured ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void onClearApiKey()}
                                className="text-[11px] text-[#8a1c14] underline-offset-2 hover:underline disabled:opacity-45"
                              >
                                Remover key salva
                              </button>
                            ) : null}
                          </>
                        ) : null}

                        {configuring.authMode === "cli" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#111]/45">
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
                                className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-2 font-[family-name:var(--font-mono)] text-[11px] outline-none transition focus:border-[#111]/35"
                                autoComplete="off"
                              />
                            </label>
                            {configuring.loginHint ? (
                              <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                                {configuring.loginHint}
                              </p>
                            ) : null}
                            {configuring.resolvedBin ? (
                              <p
                                className="truncate font-[family-name:var(--font-mono)] text-[10px] text-[#111]/45"
                                title={configuring.resolvedBin}
                              >
                                Atual: {configuring.resolvedBin}
                              </p>
                            ) : null}
                          </>
                        ) : null}

                        {configError ? (
                          <p className="text-[11px] text-[#8a1c14]">
                            {configError}
                          </p>
                        ) : null}

                        <button
                          type="submit"
                          disabled={saving}
                          className="rounded-full bg-[var(--ink)] px-3.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#2a2a2a] disabled:opacity-45"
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
