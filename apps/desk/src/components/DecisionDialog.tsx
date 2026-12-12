import { useEffect, useId, useRef, useState } from "react";
import { EffectLine } from "./EffectLine";

export interface DecisionDialogProps {
  open: boolean;
  title?: string;
  body: string;
  risk?: "low" | "medium" | "high" | null;
  reason?: string | null;
  interpretedAction?: string | null;
  /** Tradutor de efeito; escondido quando o usuário escolhe outra alternativa. */
  effectSummary?: string | null;
  limitsSummary?: string | null;
  alternatives?: string[];
  gitBranch?: string | null;
  projectLabel: string | null;
  projectSlug: string;
  requireCommitMessage?: boolean;
  commitMessage?: string;
  onCommitMessageChange?: (value: string) => void;
  busy?: boolean;
  onConfirm: (selectedAlternative?: string | null) => void;
  onReject: () => void;
  onDismiss?: () => void;
  onSelectAlternative?: (alternative: string) => void;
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
  effectSummary = null,
  limitsSummary = null,
  alternatives = [],
  gitBranch = null,
  projectLabel,
  projectSlug,
  requireCommitMessage = false,
  commitMessage = "",
  onCommitMessageChange,
  busy = false,
  onConfirm,
  onReject,
  onDismiss,
  onSelectAlternative,
}: DecisionDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const commitRef = useRef<HTMLTextAreaElement | null>(null);
  const [selectedAlternative, setSelectedAlternative] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!open) {
      setSelectedAlternative(null);
      return;
    }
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
  const shownAction = selectedAlternative || interpretedAction;
  const uniqueAlts = alternatives.filter(
    (alt, index, all) =>
      Boolean(alt?.trim()) &&
      alt !== interpretedAction &&
      all.indexOf(alt) === index,
  );

  function chooseAlternative(alt: string) {
    setSelectedAlternative(alt);
    onSelectAlternative?.(alt);
  }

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
          {!selectedAlternative ? (
            <EffectLine effect={effectSummary} limits={limitsSummary} />
          ) : null}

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
            {shownAction ? (
              <span className="rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] text-fg-muted">
                {shownAction}
              </span>
            ) : null}
            <span className="rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-fg">
              {shownProject}
            </span>
            {gitBranch ? (
              <span className="rounded-full border border-line bg-subtle px-2 py-0.5 font-mono text-[11px] text-fg-muted">
                {gitBranch}
              </span>
            ) : null}
          </div>

          {reason ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">
              {reason}
            </p>
          ) : null}

          {shownAction ? (
            <p className="text-sm text-fg">
              <span className="text-fg-muted">Interpretei:</span> {shownAction}
            </p>
          ) : null}

          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-fg-muted">Projeto</dt>
            <dd className="text-fg">{shownProject}</dd>
            <dt className="text-fg-muted">Alvo</dt>
            <dd className="text-fg">
              {shownAction || "—"}
              {shownProject ? ` · ${shownProject}` : ""}
            </dd>
            <dt className="text-fg-muted">Branch</dt>
            <dd className="font-mono text-fg">{gitBranch || "—"}</dd>
            <dt className="text-fg-muted">Risco</dt>
            <dd className="text-fg">{riskLabel(effectiveRisk)}</dd>
          </dl>

          {uniqueAlts.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-fg-muted">
                Quis outra coisa?
              </p>
              <div className="flex flex-wrap gap-1.5">
                {uniqueAlts.map((alt) => {
                  const selected = selectedAlternative === alt;
                  return (
                    <button
                      key={alt}
                      type="button"
                      disabled={busy}
                      onClick={() => chooseAlternative(alt)}
                      className={
                        selected
                          ? "rounded-lg border border-fg bg-fg px-2.5 py-1 text-[11px] font-medium text-on-fg"
                          : "rounded-lg border border-line bg-subtle px-2.5 py-1 text-[11px] font-medium text-fg hover:border-line-strong hover:bg-[var(--glass-hover)]"
                      }
                    >
                      {alt}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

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
            onClick={() => onConfirm(selectedAlternative)}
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
