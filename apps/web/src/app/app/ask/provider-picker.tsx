"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import type { AgentBackendId, AgentBackendStatus } from "@/lib/api";
import { updateAgentBackendConfig } from "@/lib/api";
import { providerIconSrc } from "./agent-icons";
import { ProviderBrandMark } from "./provider-brand";

export function ProviderPicker({
  backends,
  selectedId,
  disabled,
  onChange,
  onRefresh,
}: {
  backends: AgentBackendStatus[];
  selectedId: AgentBackendId | null;
  disabled?: boolean;
  onChange: (next: AgentBackendId) => void;
  onRefresh?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [configuringId, setConfiguringId] = useState<AgentBackendId | null>(
    null,
  );
  const [binPath, setBinPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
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
          selected.ready
            ? "border-[#111]/18 bg-white/80 text-[var(--ink)] hover:border-[#111]/40"
            : "border-[#9a6b16]/35 bg-[#9a6b16]/10 text-[#7a5512] hover:border-[#9a6b16]/55"
        }`}
        title={
          selected.ready
            ? selected.summary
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
        Agente: {selected.label}
        {!selected.ready ? " · configurar" : ""}
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 top-[calc(100%+0.4rem)] z-30 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[var(--line)] bg-[#f7f6f2] shadow-[0_18px_40px_-24px_rgba(17,17,17,0.55)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/45">
              Executor do pedido
            </p>
            {onRefresh ? (
              <button
                type="button"
                className="text-[11px] text-[var(--muted)] underline-offset-2 hover:underline"
                onClick={() => onRefresh()}
              >
                Atualizar
              </button>
            ) : null}
          </div>
          <ul className="max-h-[28rem] space-y-1 overflow-y-auto p-1.5">
            {backends.map((backend) => {
              const active = backend.id === selected.id;
              const isConfiguring = configuringId === backend.id;
              const detailLine =
                backend.detail?.trim() ||
                (backend.id === "stub"
                  ? "Sempre disponível · sem SDK/CLI"
                  : backend.loginHint || " ");
              return (
                <li key={backend.id}>
                  <div
                    className={`rounded-xl border px-3 py-2.5 transition ${
                      active
                        ? "border-[#111]/14 bg-white shadow-[0_8px_20px_-16px_rgba(17,17,17,0.5)]"
                        : "border-transparent hover:border-[#111]/08 hover:bg-white/70"
                    }`}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className="grid w-full grid-rows-[auto_2.5rem_1.25rem] gap-1 text-left"
                      onClick={() => {
                        onChange(backend.id);
                        setOpen(true);
                      }}
                    >
                      <div className="flex h-5 items-center justify-between gap-2">
                        <ProviderBrandMark id={backend.id} />
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            backend.ready
                              ? "bg-[#1ad4c5]/18 text-[#0b6f66]"
                              : "bg-[#9a6b16]/15 text-[#7a5512]"
                          }`}
                        >
                          {backend.ready ? "pronto" : "faltando"}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-[11px] leading-snug text-[var(--muted)]">
                        {backend.summary}
                      </p>
                      <p
                        className="truncate font-[family-name:var(--font-mono)] text-[10px] leading-none text-[#111]/50"
                        title={detailLine.trim() || undefined}
                      >
                        {detailLine}
                      </p>
                    </button>

                    <div className="mt-2 flex h-7 items-center gap-2">
                      {backend.authMode !== "none" ? (
                        <>
                          <button
                            type="button"
                            className="rounded-full border border-[#111]/18 bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink)] hover:border-[#111]/40"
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
                            className="rounded-full border border-transparent px-2.5 py-0.5 text-[11px] font-medium text-[#0b6f66] underline-offset-2 hover:underline"
                            onClick={(event) => event.stopPropagation()}
                          >
                            Docs
                          </a>
                        </>
                      ) : (
                        <span className="text-[11px] text-[#111]/35">
                          Sem configuração
                        </span>
                      )}
                    </div>

                    {isConfiguring && configuring ? (
                      <form
                        className="mt-2 space-y-2 rounded-lg border border-[var(--line)] bg-white/90 p-2.5"
                        onSubmit={(event) => void onSaveConfig(event)}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {!configuring.ready &&
                        configuring.installSteps.length > 0 ? (
                          <ol className="list-decimal space-y-1 rounded-lg border border-[#9a6b16]/20 bg-[#9a6b16]/06 px-2.5 py-2 pl-5 text-[11px] leading-relaxed text-[#111]/75">
                            {configuring.installSteps.map((step) => (
                              <li key={step}>{step}</li>
                            ))}
                          </ol>
                        ) : null}

                        {configuring.authMode === "apiKey" ? (
                          <>
                            <label className="block space-y-1">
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
                                className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#111]/35"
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
                            <label className="block space-y-1">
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
                                className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 font-[family-name:var(--font-mono)] text-[11px] outline-none focus:border-[#111]/35"
                                autoComplete="off"
                              />
                            </label>
                            {configuring.loginHint ? (
                              <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                                {configuring.loginHint}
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
                          className="rounded-full bg-[var(--ink)] px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-45"
                        >
                          {saving ? "Salvando…" : "Salvar"}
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
