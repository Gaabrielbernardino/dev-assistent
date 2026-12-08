import { useEffect, useId, useRef } from "react";

export interface DecisionDialogProps {
  open: boolean;
  title?: string;
  body: string;
  risk?: "low" | "medium" | "high" | null;
  reason?: string | null;
  interpretedAction?: string | null;
  projectLabel: string | null;
  projectSlug: string;
  requireCommitMessage?: boolean;
  commitMessage?: string;
  onCommitMessageChange?: (value: string) => void;
  busy?: boolean;
  onConfirm: () => void;
  onReject: () => void;
  onDismiss?: () => void;
}

function riskLabel(risk: "low" | "medium" | "high") {
  if (risk === "high") return "Risco alto";
  if (risk === "medium") return "Risco médio";
  return "Risco baixo";
}

export function DecisionDialog({
  open,
  title = "Decisão necessária",
  body,
  risk = null,
  reason = null,
  interpretedAction = null,
  projectLabel,
  projectSlug,
  requireCommitMessage = false,
  commitMessage = "",
  onCommitMessageChange,
  busy = false,
  onConfirm,
  onReject,
  onDismiss,
}: DecisionDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const commitRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (requireCommitMessage) {
      commitRef.current?.focus();
      commitRef.current?.select();
    } else {
      confirmRef.current?.focus();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onDismiss?.();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onDismiss, requireCommitMessage]);

  if (!open) return null;

  const commitOk = !requireCommitMessage || Boolean(commitMessage.trim());
  const canConfirm = Boolean(projectSlug) && commitOk && !busy;
  const effectiveRisk = risk ?? "medium";
  const shownProject = projectLabel || projectSlug || "não definido";

  return (
    <div
      className="ui-overlay fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onDismiss?.();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="ui-dialog w-full max-w-md overflow-hidden border-warning/35 shadow-[0_24px_64px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-start gap-3 border-b border-line bg-warning/8 px-4 py-3">
          <span
            aria-hidden
            className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-warning/30 bg-warning/10 text-sm font-bold text-warning"
          >
            !
          </span>
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-sm font-semibold tracking-tight text-fg"
            >
              {title}
            </h2>
            <p
              id={descriptionId}
              className="mt-1 line-clamp-3 text-sm leading-relaxed text-fg-muted"
            >
              {body}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1.5">
            <span
              className={
                effectiveRisk === "high"
                  ? "rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger"
                  : effectiveRisk === "medium"
                    ? "rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning"
                    : "rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-fg-muted"
              }
            >
              {riskLabel(effectiveRisk)}
            </span>
            {interpretedAction ? (
              <span className="rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] text-fg-muted">
                {interpretedAction}
              </span>
            ) : null}
            <span className="rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-fg">
              {shownProject}
            </span>
          </div>

          {reason ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">
              {reason}
            </p>
          ) : null}

          <p className="text-sm text-fg">
            <span className="text-fg-muted">Projeto:</span> {shownProject}
          </p>

          {requireCommitMessage ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-fg-muted">
                Mensagem do commit
              </span>
              <textarea
                ref={commitRef}
                value={commitMessage}
                maxLength={72}
                rows={2}
                disabled={busy}
                onChange={(event) =>
                  onCommitMessageChange?.(event.target.value)
                }
                placeholder="ex.: feat: adiciona confirmação nativa"
                className="ui-field min-h-[3.5rem] resize-none"
              />
              <span className="text-[11px] text-fg-muted">
                Você ou o agente podem definir. Máx. 72 caracteres.
              </span>
            </label>
          ) : null}

          {!projectSlug ? (
            <p className="text-xs text-danger">
              Nenhum projeto definido. Cadastre um em Projetos e tente de novo.
            </p>
          ) : null}
        </div>

        <div className="ui-dialog-footer">
          <button
            type="button"
            onClick={onReject}
            disabled={busy}
            className="ui-btn ui-btn-secondary ui-btn-sm"
          >
            {busy ? "…" : "Recusar"}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={!canConfirm}
            className="ui-btn ui-btn-primary ui-btn-sm"
          >
            {busy ? "Confirmando…" : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}
