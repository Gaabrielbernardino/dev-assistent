import { useEffect, useId, useRef } from "react";
import type { AppUpdateOffer, AppUpdateProgress } from "@/lib/app-update";

export interface UpdateAvailableDialogProps {
  open: boolean;
  offer: AppUpdateOffer | null;
  busy?: boolean;
  progress?: AppUpdateProgress | null;
  errorMessage?: string | null;
  onLater: () => void;
  onInstall: () => void;
}

function progressLabel(progress: AppUpdateProgress | null | undefined): string {
  if (!progress) return "Atualizar agora";
  if (progress.phase === "installing") return "Instalando…";
  if (progress.phase === "downloading") {
    if (typeof progress.percent === "number") {
      return `Baixando ${progress.percent}%`;
    }
    return "Baixando…";
  }
  if (progress.phase === "error") return "Tentar de novo";
  return "Atualizar agora";
}

export function UpdateAvailableDialog({
  open,
  offer,
  busy = false,
  progress = null,
  errorMessage = null,
  onLater,
  onInstall,
}: UpdateAvailableDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const laterButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    laterButtonRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onLater();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onLater]);

  if (!open || !offer) return null;

  const percent =
    typeof progress?.percent === "number" ? progress.percent : null;

  return (
    <div
      className="ui-overlay fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onLater();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="ui-dialog w-full max-w-md overflow-hidden"
      >
        <div className="border-b border-line px-4 py-3">
          <h2
            id={titleId}
            className="text-sm font-semibold tracking-tight text-fg"
          >
            Nova versão disponível
          </h2>
          <p
            id={descriptionId}
            className="mt-1 text-sm leading-relaxed text-fg-muted"
          >
            Você está em{" "}
            <span className="font-medium text-fg">{offer.currentVersion}</span>
            . A versão{" "}
            <span className="font-medium text-fg">{offer.latestVersion}</span>
            {offer.prerelease ? " (pré-release)" : ""} já saiu. A atualização é
            opcional — o app baixa e instala por aqui.
          </p>
        </div>

        <div className="space-y-3 p-4 text-sm text-fg">
          {offer.notes ? (
            <p className="text-xs leading-relaxed text-fg-muted">{offer.notes}</p>
          ) : (
            <p className="text-xs text-fg-muted">
              No Windows o app fecha e o instalador mostra o progresso (pode
              levar alguns minutos) e reabre o app ao terminar; no Mac o app é
              substituído e reabre sozinho.
            </p>
          )}

          {busy || percent !== null ? (
            <div className="space-y-1.5">
              <div className="h-1.5 overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-fg/80 transition-[width] duration-200"
                  style={{
                    width: `${Math.max(4, percent ?? (busy ? 8 : 0))}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-fg-muted">
                {progress?.phase === "installing"
                  ? "Fechando o app para instalar…"
                  : progressLabel(progress)}
              </p>
            </div>
          ) : null}

          {errorMessage ? (
            <p className="text-xs text-danger">{errorMessage}</p>
          ) : null}
        </div>

        <div className="ui-dialog-footer">
          <button
            ref={laterButtonRef}
            type="button"
            disabled={busy}
            onClick={onLater}
            className="ui-btn ui-btn-secondary ui-btn-sm"
          >
            Agora não
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onInstall}
            className="ui-btn ui-btn-primary ui-btn-sm"
          >
            {busy ? progressLabel(progress) : "Atualizar agora"}
          </button>
        </div>
      </div>
    </div>
  );
}
