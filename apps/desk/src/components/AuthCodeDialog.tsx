import { FormEvent, useEffect, useId, useRef } from "react";

export interface AuthCodeDialogProps {
  open: boolean;
  title: string;
  description: string;
  value: string;
  busy?: boolean;
  error?: string | null;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function AuthCodeDialog({
  open,
  title,
  description,
  value,
  busy = false,
  error = null,
  onChange,
  onSubmit,
  onCancel,
}: AuthCodeDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !value.trim()) return;
    onSubmit();
  }

  return (
    <div
      className="ui-overlay fixed inset-0 z-[80] flex items-center justify-center p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onSubmit={handleSubmit}
        className="ui-dialog w-full max-w-md"
      >
        <div className="p-5">
          <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-subtle text-fg">
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
          </div>
          <h2
            id={titleId}
            className="text-base font-semibold tracking-tight text-fg"
          >
            {title}
          </h2>
          <p
            id={descriptionId}
            className="mt-1.5 text-sm leading-relaxed text-fg-muted"
          >
            {description}
          </p>

          <label htmlFor={inputId} className="mt-4 block space-y-1.5">
            <span className="text-xs font-medium text-fg-muted">
              Código de autenticação
            </span>
            <input
              id={inputId}
              ref={inputRef}
              value={value}
              disabled={busy}
              onChange={(event) => onChange(event.target.value)}
              placeholder="Cole o código da página…"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              className="ui-field font-mono text-xs disabled:opacity-45"
            />
          </label>

          {error ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>

        <div className="ui-dialog-footer">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="ui-btn ui-btn-secondary ui-btn-sm"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !value.trim()}
            className="ui-btn ui-btn-primary ui-btn-sm"
          >
            {busy ? "Enviando…" : "Enviar código"}
          </button>
        </div>
      </form>
    </div>
  );
}
