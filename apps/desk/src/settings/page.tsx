import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import {
  getSettings,
  updateSettings,
  type AppSettings,
} from "@/lib/api";
import { useEffect, useState } from "react";

type SettingsSection = "general" | "security";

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
            Atenção: ações destrutivas podem rodar sem perguntar.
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
  const [error, setError] = useState<string | null>(null);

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
    return () => {
      cancelled = true;
    };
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

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-canvas text-fg">
      <header className="desk-drag shrink-0 border-b border-line bg-surface">
        <div className="flex h-11 items-center gap-2 px-3 sm:px-4">
          <button
            type="button"
            onClick={() => { window.location.hash = ""; }}
            className="desk-no-drag ui-btn ui-btn-ghost ui-btn-sm"
          >
            ← Mesa
          </button>
          <div className="desk-no-drag flex min-w-0 items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-subtle text-fg">
              <SettingsIcon />
            </span>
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
                    : "text-fg-muted hover:bg-subtle hover:text-fg"
                }`}
              >
                <SettingsIcon />
                Geral
              </button>
            </li>
            <li className="flex-1 lg:flex-none">
              <button
                type="button"
                onClick={() => setSection("security")}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  section === "security"
                    ? "bg-subtle font-medium text-fg"
                    : "text-fg-muted hover:bg-subtle hover:text-fg"
                }`}
              >
                <ShieldIcon />
                Segurança e auditoria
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
                  Use o menu à esquerda para Segurança e auditoria — gates de
                  confirmação e trilha de decisão.
                </p>
              </div>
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
                description="Commit, push, merge, delete, deploy e outras ações arriscadas pedem sua decisão explícita antes de executar."
                checked={settings.requireHighImpactConfirmation}
                busy={busy}
                dangerOff
                onChange={(next) =>
                  void patch({ requireHighImpactConfirmation: next })
                }
              />
              <SettingRow
                title="Popup nativo de confirmação"
                description="No app desktop, mostra um popup always-on-top quando uma decisão é necessária — mesmo com outra janela em foco."
                checked={settings.nativeDecisionPopup}
                busy={busy}
                onChange={(next) => void patch({ nativeDecisionPopup: next })}
              />
              <SettingRow
                title="Registrar auditoria de decisões"
                description="Guarda quem confirmou ou recusou, quando, o risco e o contexto do pedido para revisão depois."
                checked={settings.recordDecisionAudit}
                busy={busy}
                onChange={(next) => void patch({ recordDecisionAudit: next })}
              />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
