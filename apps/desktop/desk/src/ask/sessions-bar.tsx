import { memo, type RefObject } from "react";
import type { DeskSession, WorkSession } from "@/lib/api";
import { CheckIcon, CloseIcon, PlusIcon } from "./page-icons";

export type SessionsBarProps = {
  session: DeskSession | null;
  workSessions: WorkSession[];
  busy: boolean;
  namingSession: boolean;
  newSessionTitle: string;
  newSessionInputRef: RefObject<HTMLInputElement | null>;
  onClearSessionContext: () => void;
  onSelectWorkSession: (id: string) => void;
  onRemove: (id: string, title: string) => void;
  onStartNaming: () => void;
  onCancelNaming: () => void;
  onConfirmNew: () => void;
  onNewSessionTitleChange: (value: string) => void;
};

export const SessionsBar = memo(function SessionsBar({
  session,
  workSessions,
  busy,
  namingSession,
  newSessionTitle,
  newSessionInputRef,
  onClearSessionContext,
  onSelectWorkSession,
  onRemove,
  onStartNaming,
  onCancelNaming,
  onConfirmNew,
  onNewSessionTitleChange,
}: SessionsBarProps) {
  return (
  <div className="shrink-0 border-b border-line px-3 pb-2.5 pt-3 sm:px-4">
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="ui-eyebrow">Sessões</h2>
      {session?.active && session.activeProjectSlug ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void onClearSessionContext();
          }}
          title="Mantém o projeto, zera o resumo acumulado da sessão e substitui esta aba (sem herdar handoff)"
          className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-50"
        >
          Limpar sessão
        </button>
      ) : null}
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      {workSessions.map((ws) => {
        const active = session?.activeWorkSessionId === ws.id;
        const canRemove = workSessions.length > 1;
        return (
          <div
            key={ws.id}
            className={`group inline-flex h-7 max-w-full items-center overflow-hidden rounded-md border text-xs font-medium transition ${
              active
                ? "border-line-strong bg-surface text-fg shadow-card"
                : "border-line bg-transparent text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
            }`}
          >
            <button
              type="button"
              disabled={busy}
              aria-current={active || undefined}
              onClick={() => onSelectWorkSession(ws.id)}
              className="flex h-full min-w-0 items-center gap-1.5 px-2.5 disabled:opacity-45"
            >
              {active ? (
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
                />
              ) : null}
              <span className="truncate">{ws.title}</span>
            </button>
            {canRemove ? (
              <button
                type="button"
                disabled={busy}
                title={`Remover ${ws.title}`}
                aria-label={`Remover ${ws.title}`}
                onClick={() => onRemove(ws.id, ws.title)}
                className="flex h-full items-center border-l border-line px-1.5 text-fg-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-45"
              >
                <CloseIcon />
              </button>
            ) : null}
          </div>
        );
      })}
      {namingSession ? (
        <form
          className="inline-flex h-7 items-center overflow-hidden rounded-md border border-accent bg-surface shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_18%,transparent)]"
          onSubmit={(e) => {
            e.preventDefault();
            onConfirmNew();
          }}
        >
          <label htmlFor="new-session-title" className="sr-only">
            Nome da nova sessão
          </label>
          <input
            id="new-session-title"
            ref={newSessionInputRef}
            value={newSessionTitle}
            disabled={busy}
            onChange={(e) => onNewSessionTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onCancelNaming();
              }
            }}
            onBlur={() => {
              if (busy) return;
              window.setTimeout(() => {
                if (
                  document.activeElement ===
                  newSessionInputRef.current
                ) {
                  return;
                }
                onCancelNaming();
              }, 0);
            }}
            placeholder={`Sessão ${workSessions.length + 1}`}
            className="h-full w-[8.5rem] bg-transparent px-2.5 text-xs font-medium text-fg outline-none placeholder:text-fg-muted/70 disabled:opacity-45"
          />
          <button
            type="submit"
            disabled={busy}
            title="Criar e abrir sessão"
            aria-label="Criar e abrir sessão"
            onMouseDown={(e) => e.preventDefault()}
            className="flex h-full items-center border-l border-line px-2 text-fg transition hover:bg-[var(--glass-hover)] disabled:opacity-45"
          >
            <CheckIcon />
          </button>
        </form>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={onStartNaming}
          title="Cria e abre uma sessão limpa nesta mesa"
          className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-line-strong px-2.5 text-xs font-medium text-fg-muted transition hover:border-fg-muted hover:text-fg disabled:opacity-45"
        >
          <PlusIcon />
          Nova sessão
        </button>
      )}
    </div>
  </div>
  );
});
