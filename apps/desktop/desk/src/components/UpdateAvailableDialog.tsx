import { useEffect, useId, useRef } from "react";
import type { AppUpdateOffer } from "@/lib/app-update";

export interface UpdateAvailableDialogProps {
  open: boolean;
  offer: AppUpdateOffer | null;
  busy?: boolean;
  onLater: () => void;
  onDownload: () => void;
}

export function UpdateAvailableDialog({
  open,
  offer,
  busy = false,
  onLater,
  onDownload,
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
            opcional — pode continuar usando esta instalação.
          </p>
        </div>

        <div className="space-y-2 p-4 text-sm text-fg">
          {offer.notes ? (
            <p className="text-xs leading-relaxed text-fg-muted">{offer.notes}</p>
          ) : (
            <p className="text-xs text-fg-muted">
              Baixe o instalador da release e rode por cima da versão atual.
            </p>
          )}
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
            onClick={onDownload}
            className="ui-btn ui-btn-primary ui-btn-sm"
          >
            {busy ? "Abrindo…" : "Baixar atualização"}
          </button>
        </div>
      </div>
    </div>
  );
}
