import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import {
  exportAuditTrail,
  getSettings,
  updateSettings,
  type AppSettings,
} from "@/lib/api";
import {
  clearDismissedUpdateVersion,
  dismissUpdateVersion,
  fetchLatestAppUpdate,
  installAppUpdate,
  openUpdateDownload,
  subscribeUpdateProgress,
  type AppUpdateOffer,
  type AppUpdateProgress,
} from "@/lib/app-update";
import {
  TELEMETRY_COLLECTS,
  TELEMETRY_NEVER,
  telemetryStatusLabel,
} from "@/lib/privacy-copy";
import { UpdateAvailableDialog } from "@/components/UpdateAvailableDialog";
import { ReliabilityPanel } from "./reliability-panel";
import { useEffect, useState } from "react";

type SettingsSection =
  | "general"
  | "updates"
  | "security"
  | "privacy"
  | "metrics";

function SettingsIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6.7 1.9h2.6l.3 1.2a4.8 4.8 0 0 1 1.1.6l1.2-.5 1.3 1.3-.5 1.2c.3.3.5.7.6 1.1l1.2.3v2.6l-1.2.3a4.8 4.8 0 0 1-.6 1.1l.5 1.2-1.3 1.3-1.2-.5a4.8 4.8 0 0 1-1.1.6l-.3 1.2H6.7l-.3-1.2a4.8 4.8 0 0 1-1.1-.6l-1.2.5L2.8 11l.5-1.2a4.8 4.8 0 0 1-.6-1.1L1.5 8.4V5.8l1.2-.3c.1-.4.3-.8.6-1.1l-.5-1.2L4.1 1.9l1.2.5c.3-.2.7-.5 1.1-.6l.3-1.2Z" />
      <circle cx="8" cy="8" r="2.1" />
    </svg>
  );
}

function ShieldIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 1.8 13 3.6v3.7c0 3.1-2.1 5.2-5 6.1-2.9-.9-5-3-5-6.1V3.6L8 1.8Z" />
      <path d="M6.2 8.1 7.4 9.3 10 6.6" />
    </svg>
  );
}

function PrivacyIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
    </svg>
  );
}

function UpdateIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 8a5 5 0 0 1 8.9-3.1L13 6" />
      <path d="M13 3v3h-3" />
      <path d="M13 8a5 5 0 0 1-8.9 3.1L3 10" />
      <path d="M3 13v-3h3" />
    </svg>
  );
}

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
        checked
          ? "border-accent bg-accent"
          : "border-line-strong bg-subtle"
      } ${disabled ? "opacity-50" : ""}`}
    >
      <span
        aria-hidden
        className={`inline-block h-4 w-4 rounded-full bg-on-fg transition ${
          checked ? "translate-x-6" : "translate-x-1"
        } ${checked ? "bg-white dark:bg-canvas" : "bg-fg-muted"}`}
      />
    </button>
  );
}

function SettingRow({
  title,
  description,
  checked,
  busy,
  onChange,
  dangerOff,
}: {
  title: string;
  description: string;
  checked: boolean;
  busy?: boolean;
  onChange: (next: boolean) => void;
  dangerOff?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-fg-muted">
          {description}
        </p>
        {dangerOff && !checked ? (
          <p className="mt-2 text-xs text-warning">
            Atenção: commit/push, diff amplo, baixa confiança, ação indefinida e
            portões de etapa do Modo Construir seguem sem perguntar. Só falta de
            projeto (escolher onde rodar) ainda pede confirmação.
          </p>
        ) : null}
      </div>
      <Toggle
        checked={checked}
        disabled={busy}
        onChange={onChange}
        label={title}
      />
    </div>
  );
}

export default function SettingsPage() {
  const [section, setSection] = useState<SettingsSection>("security");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateCheckBusy, setUpdateCheckBusy] = useState(false);
  const [updateOffer, setUpdateOffer] = useState<AppUpdateOffer | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [updateDownloadBusy, setUpdateDownloadBusy] = useState(false);
  const [updateProgress, setUpdateProgress] =
    useState<AppUpdateProgress | null>(null);
  const [updateInstallError, setUpdateInstallError] = useState<string | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    void getSettings()
      .then((next) => {
        if (!cancelled) setSettings(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Falha ao carregar configurações",
          );
        }
      });
    void window.deskAssistant
      ?.getVersion?.()
      .then((v) => {
        if (!cancelled && v) setAppVersion(v);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (section !== "updates") return;
    if (!window.deskAssistant?.checkForUpdates) return;
    if (updateOffer || updateCheckBusy || updateMessage) return;
    void checkForUpdates();
    // Só na primeira entrada na seção nesta visita.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intencional
  }, [section]);

  useEffect(() => {
    return subscribeUpdateProgress((next) => {
      setUpdateProgress(next);
      if (next.phase === "error" && next.message) {
        setUpdateInstallError(next.message);
      }
    });
  }, []);

  async function patch(partial: Partial<AppSettings>) {
    setBusy(true);
    setError(null);
    try {
      const next = await updateSettings(partial);
      setSettings(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao salvar configurações",
      );
    } finally {
      setBusy(false);
    }
  }

  async function checkForUpdates() {
    setUpdateCheckBusy(true);
    setUpdateMessage(null);
    setError(null);
    try {
      if (!window.deskAssistant?.checkForUpdates) {
        setUpdateMessage(
          "A verificação de atualização só funciona no app desktop.",
        );
        return;
      }
      clearDismissedUpdateVersion();
      const offer = await fetchLatestAppUpdate({ respectDismissed: false });
      if (offer) {
        setUpdateOffer(offer);
        setUpdateMessage(
          `Nova versão ${offer.latestVersion} disponível (você tem ${offer.currentVersion}). A atualização é opcional.`,
        );
      } else {
        setUpdateOffer(null);
        setUpdateMessage(
          appVersion
            ? `Você já está na versão mais recente (${appVersion}).`
            : "Você já está na versão mais recente.",
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Falha ao verificar atualizações",
      );
    } finally {
      setUpdateCheckBusy(false);
    }
  }

  async function installUpdateNow() {
    if (!updateOffer) return;
    setUpdateDownloadBusy(true);
    setUpdateInstallError(null);
    setUpdateProgress({
      phase: "downloading",
      percent: 0,
      transferred: 0,
      total: 0,
    });
    try {
      await installAppUpdate(updateOffer);
      dismissUpdateVersion(updateOffer.latestVersion);
      setUpdateMessage("Instalando… o app vai reiniciar.");
    } catch (err) {
      setUpdateInstallError(
        err instanceof Error
          ? err.message
          : "Não foi possível instalar a atualização",
      );
      setUpdateDownloadBusy(false);
    }
  }

  async function openReleasesPage() {
    try {
      await openUpdateDownload(
        "https://github.com/Gaabrielbernardino/dev-assistent/releases",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível abrir a página de releases",
      );
    }
  }

  async function downloadAuditTrail() {
    setExportBusy(true);
    setError(null);
    try {
      const payload = await exportAuditTrail();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dev-assistant-audit-${payload.exportedAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao exportar trilha",
      );
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <>
    <main className="flex h-dvh flex-col overflow-hidden bg-transparent text-fg">
      <header className="desk-drag relative z-50 shrink-0 border-b border-line/70 bg-surface/75 backdrop-blur-xl">
        <div className="flex h-11 items-center gap-2 px-3 sm:px-4">
          <button
            type="button"
            onClick={() => { window.location.hash = ""; }}
            className="desk-no-drag ui-btn ui-btn-ghost ui-btn-sm"
          >
            ← Mesa
          </button>
          <div className="desk-no-drag flex min-w-0 items-center gap-2">
            <BrandLogo className="h-8 w-9" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight">
                Configurações
              </h1>
              <p className="truncate text-[11px] text-fg-muted">
                Preferências da aplicação
              </p>
            </div>
          </div>
          <div className="desk-no-drag ml-auto flex items-center gap-1.5">
            <ThemeToggle />
            <WindowChrome />
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-4 p-4 lg:flex-row lg:gap-6 lg:p-6">
        <nav className="shrink-0 lg:w-56">
          <p className="mb-2 px-2 text-[11px] font-medium uppercase tracking-wide text-fg-muted">
            Menu
          </p>
          <ul className="flex gap-1 lg:flex-col">
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("general")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "general"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                <SettingsIcon />
                Geral
              </button>
            </li>
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("updates")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "updates"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                <UpdateIcon />
                Atualização
              </button>
            </li>
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("security")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "security"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                <ShieldIcon />
                Segurança e auditoria
              </button>
            </li>
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("privacy")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "privacy"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                <PrivacyIcon />
                Privacidade
              </button>
            </li>
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("metrics")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "metrics"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                <span className="grid h-4 w-4 place-items-center text-[11px] font-bold">
                  %
                </span>
                Confiabilidade
              </button>
            </li>
          </ul>
        </nav>

        <section className="min-h-0 flex-1 overflow-y-auto">
          {error ? (
            <p className="mb-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}

          {!settings ? (
            <div className="ui-card p-6 text-sm text-fg-muted">
              Carregando configurações…
            </div>
          ) : section === "general" ? (
            <div className="ui-card overflow-hidden">
              <header className="ui-card-header">
                <h2 className="text-sm font-semibold tracking-tight">Geral</h2>
              </header>
              <div className="space-y-3 p-4 text-sm text-fg-muted">
                <p>
                  O tema claro/escuro fica no ícone ao lado do título. Em breve:
                  idioma, atalhos e comportamento da mesa.
                </p>
                <p className="text-xs">
                  Use o menu à esquerda para Atualização, Segurança, auditoria e
                  Privacidade.
                </p>
                {appVersion ? (
                  <p className="text-xs text-fg-muted">
                    Versão do app:{" "}
                    <span className="font-medium text-fg">{appVersion}</span>
                  </p>
                ) : null}
              </div>
            </div>
          ) : section === "updates" ? (
            <div className="ui-card overflow-hidden">
              <header className="ui-card-header">
                <div className="flex items-center gap-2">
                  <UpdateIcon className="h-4 w-4" />
                  <h2 className="text-sm font-semibold tracking-tight">
                    Atualização
                  </h2>
                </div>
              </header>
              <div className="space-y-4 p-4 text-sm text-fg">
                <div className="space-y-1 text-fg-muted">
                  <p>
                    Versão instalada:{" "}
                    <span className="font-medium text-fg">
                      {appVersion ?? "—"}
                    </span>
                  </p>
                  <p className="text-xs leading-relaxed">
                    A atualização é opcional. O app baixa e instala sozinho
                    (Windows: instalador silencioso; Mac: substitui o .app e
                    reabre). Também dá para abrir as releases no GitHub.
                  </p>
                </div>

                {updateOffer ? (
                  <div className="rounded-lg border border-line bg-subtle/60 px-3 py-3">
                    <p className="text-sm font-medium text-fg">
                      Nova versão {updateOffer.latestVersion}
                      {updateOffer.prerelease ? " (pré-release)" : ""}
                    </p>
                    {updateOffer.notes ? (
                      <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                        {updateOffer.notes}
                      </p>
                    ) : null}
                    {updateDownloadBusy || updateProgress ? (
                      <div className="mt-3 space-y-1.5">
                        <div className="h-1.5 overflow-hidden rounded-full bg-subtle">
                          <div
                            className="h-full rounded-full bg-fg/80 transition-[width] duration-200"
                            style={{
                              width: `${Math.max(
                                4,
                                updateProgress?.percent ??
                                  (updateDownloadBusy ? 8 : 0),
                              )}%`,
                            }}
                          />
                        </div>
                        <p className="text-[11px] text-fg-muted">
                          {updateProgress?.phase === "installing"
                            ? "Fechando o app para instalar…"
                            : typeof updateProgress?.percent === "number"
                              ? `Baixando ${updateProgress.percent}%`
                              : "Preparando download…"}
                        </p>
                      </div>
                    ) : null}

                    {updateInstallError ? (
                      <p className="mt-2 text-xs text-danger">
                        {updateInstallError}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={updateDownloadBusy}
                        onClick={() => void installUpdateNow()}
                        className="ui-btn ui-btn-primary ui-btn-sm"
                      >
                        {updateDownloadBusy
                          ? "Atualizando…"
                          : "Atualizar agora"}
                      </button>
                      <button
                        type="button"
                        disabled={updateDownloadBusy}
                        onClick={() => {
                          dismissUpdateVersion(updateOffer.latestVersion);
                          setUpdateOffer(null);
                          setUpdateProgress(null);
                          setUpdateInstallError(null);
                          setUpdateMessage(
                            "Atualização adiada. Pode verificar de novo quando quiser.",
                          );
                        }}
                        className="ui-btn ui-btn-secondary ui-btn-sm"
                      >
                        Agora não
                      </button>
                    </div>
                  </div>
                ) : null}

                {updateMessage ? (
                  <p className="text-xs text-fg-muted">{updateMessage}</p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={updateCheckBusy}
                    onClick={() => void checkForUpdates()}
                    className="ui-btn ui-btn-secondary ui-btn-sm"
                  >
                    {updateCheckBusy
                      ? "Verificando…"
                      : "Verificar atualizações"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openReleasesPage()}
                    className="ui-btn ui-btn-ghost ui-btn-sm"
                  >
                    Ver releases no GitHub
                  </button>
                </div>
              </div>
            </div>
          ) : section === "metrics" ? (
            <ReliabilityPanel />
          ) : section === "privacy" ? (
            <div className="ui-card overflow-hidden">
              <header className="ui-card-header">
                <div className="flex items-center gap-2">
                  <PrivacyIcon className="h-4 w-4" />
                  <h2 className="text-sm font-semibold tracking-tight">
                    Privacidade
                  </h2>
                </div>
              </header>
              {(() => {
                const status = telemetryStatusLabel({
                  consent: settings.telemetryConsent,
                  enabled: settings.telemetryEnabled,
                });
                return (
                  <div className="space-y-4 border-b border-line p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          status.collecting
                            ? "border-success/35 bg-success/10 text-success"
                            : "border-line bg-subtle text-fg-muted"
                        }`}
                      >
                        {status.short}
                      </span>
                      <span className="text-[11px] text-fg-muted">
                        Consentimento:{" "}
                        {settings.telemetryConsent === "accepted"
                          ? "aceitou"
                          : settings.telemetryConsent === "declined"
                            ? "recusou"
                            : "não escolheu"}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-fg-muted">
                      {status.detail}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium text-fg">
                          O que podemos coletar
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-fg-muted">
                          {TELEMETRY_COLLECTS.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-fg">
                          O que não coletamos
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-fg-muted">
                          {TELEMETRY_NEVER.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <p className="text-[11px] text-fg-muted">
                      Para desligar: use o toggle abaixo. A mudança vale na hora
                      e fica salva neste computador.
                    </p>
                  </div>
                );
              })()}
              <SettingRow
                title="Telemetria opcional"
                description="Ajuda a melhorar estabilidade. Só liga após aceite explícito (opt-in)."
                checked={settings.telemetryEnabled}
                busy={busy}
                onChange={(next) =>
                  void patch({
                    telemetryConsent: next ? "accepted" : "declined",
                    telemetryEnabled: next,
                  })
                }
              />
            </div>
          ) : (
            <div className="ui-card overflow-hidden">
              <header className="ui-card-header">
                <div className="flex items-center gap-2">
                  <ShieldIcon className="h-4 w-4 text-warning" />
                  <h2 className="text-sm font-semibold tracking-tight">
                    Segurança e auditoria
                  </h2>
                </div>
              </header>
              <SettingRow
                title="Confirmar ações de alto impacto"
                description="Antes de executar: commit, push, merge, delete, deploy e secrets. Depois do agente: diffs grandes ou paths sensíveis pedem aceite para manter (recusar desfaz)."
                checked={settings.requireHighImpactConfirmation}
                busy={busy}
                dangerOff
                onChange={(next) =>
                  void patch({ requireHighImpactConfirmation: next })
                }
              />
              <SettingRow
                title="Popup nativo de confirmação"
                description="Abre automaticamente o popup de decisão (janela always-on-top no desktop ou modal). Desligado, a decisão fica apenas no card da mesa."
                checked={settings.nativeDecisionPopup}
                busy={busy}
                onChange={(next) => void patch({ nativeDecisionPopup: next })}
              />
              <SettingRow
                title="Registrar auditoria de decisões"
                description="Guarda quem confirmou ou recusou, quando, o risco e o contexto da solicitação para revisão depois."
                checked={settings.recordDecisionAudit}
                busy={busy}
                onChange={(next) => void patch({ recordDecisionAudit: next })}
              />
              <div className="border-t border-line px-4 py-4">
                <p className="text-sm font-medium text-fg">
                  Exportar trilha de eventos
                </p>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  JSON com status, decisões e códigos de interpretação —
                  sem utterance completa, paths ou secrets.
                </p>
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void downloadAuditTrail()}
                  className="ui-btn ui-btn-secondary ui-btn-sm mt-3"
                >
                  {exportBusy ? "Exportando…" : "Baixar JSON"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
    <UpdateAvailableDialog
      open={Boolean(updateOffer) && section !== "updates"}
      offer={updateOffer}
      busy={updateDownloadBusy}
      progress={updateProgress}
      errorMessage={updateInstallError}
      onLater={() => {
        if (updateDownloadBusy) return;
        if (updateOffer) dismissUpdateVersion(updateOffer.latestVersion);
        setUpdateOffer(null);
        setUpdateProgress(null);
        setUpdateInstallError(null);
      }}
      onInstall={() => void installUpdateNow()}
    />
    </>
  );
}
