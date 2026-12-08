"use client";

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
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(10, 21, 48, 0.72)" }}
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
        className="w-full max-w-md animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] rounded-xl border border-[#c8c4be] p-6"
        style={{
          backgroundColor: "#ffffff",
          color: "#1a1a1a",
          boxShadow: "rgba(15, 15, 15, 0.28) 0px 24px 48px -8px",
        }}
      >
        <h2
          id={titleId}
          className="text-base font-semibold tracking-tight"
          style={{ color: "#1a1a1a" }}
        >
          {title}
        </h2>
        <p
          id={descriptionId}
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "#5d5b54" }}
        >
          {description}
        </p>

        <label htmlFor={inputId} className="mt-4 block space-y-1.5">
          <span
            className="text-xs font-medium"
            style={{ color: "#5d5b54" }}
          >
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
            className="w-full rounded-lg border px-3 py-2.5 font-[family-name:var(--font-mono)] text-xs outline-none transition disabled:opacity-45"
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#c8c4be",
              color: "#1a1a1a",
            }}
          />
        </label>

        {error ? (
          <p
            role="alert"
            className="mt-2 text-sm"
            style={{ color: "#e03131" }}
          >
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border px-[18px] py-2.5 text-sm font-medium transition disabled:opacity-45"
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#c8c4be",
              color: "#1a1a1a",
            }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !value.trim()}
            className="rounded-lg px-[18px] py-2.5 text-sm font-medium text-white transition disabled:opacity-45"
            style={{
              backgroundColor: busy || !value.trim() ? "#e5e3df" : "#5645d4",
              color: busy || !value.trim() ? "#a4a097" : "#ffffff",
            }}
          >
            {busy ? "Enviando…" : "Enviar código"}
          </button>
        </div>
      </form>
    </div>
  );
}
