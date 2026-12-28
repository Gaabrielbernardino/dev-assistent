import { memo, type RefObject } from "react";
import type { DeskSession, WorkSession } from "@/lib/api";
import { CheckIcon, CloseIcon, IsolatedIcon, PlusIcon } from "./page-icons";
import type { SessionActivity } from "./project-activity";

const ACTIVITY_DOT: Record<SessionActivity, { className: string; label: string }> = {
  running: { className: "bg-accent run-pulse", label: "agente trabalhando" },
  decision: { className: "bg-warning", label: "esperando sua decisão" },
  queued: { className: "border border-fg-muted", label: "na fila" },
};

export type SessionsBarProps = {
  session: DeskSession | null;
  workSessions: WorkSession[];
  /** Sessões com agente rodando, na fila ou esperando decisão. */
  activity: Record<string, SessionActivity>;
  busy: boolean;
  namingSession: boolean;
  newSessionTitle: string;
  /** A nova sessão terá uma cópia isolada do projeto. */
  newSessionIsolated: boolean;
  newSessionInputRef: RefObject<HTMLInputElement | null>;
  onClearSessionContext: () => void;
  /** Abre a integração da cópia isolada da sessão ativa. */
  onIntegrate: (id: string, title: string) => void;
  onSelectWorkSession: (id: string) => void;
  onRemove: (id: string, title: string) => void;
  onStartNaming: () => void;
  onCancelNaming: () => void;
  onConfirmNew: () => void;
  onNewSessionTitleChange: (value: string) => void;
  onNewSessionIsolatedChange: (value: boolean) => void;
};

export const SessionsBar = memo(function SessionsBar({
  session,
  workSessions,
  activity,
  busy,
  namingSession,
  newSessionTitle,
  newSessionIsolated,
  newSessionInputRef,
  onClearSessionContext,
  onIntegrate,
  onSelectWorkSession,
  onRemove,
  onStartNaming,
  onCancelNaming,
  onConfirmNew,
  onNewSessionTitleChange,
  onNewSessionIsolatedChange,
}: SessionsBarProps) {
  const isolatedActive = workSessions.find(
    (ws) => ws.id === session?.activeWorkSessionId && ws.worktree,
  );
  return (
  <div className="shrink-0 border-b border-line px-3 pb-2.5 pt-3 sm:px-4">
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="ui-eyebrow mr-auto">Sessões</h2>
      {isolatedActive ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => onIntegrate(isolatedActive.id, isolatedActive.title)}
          title="Mostra o que mudou na cópia isolada e traz para o projeto depois da sua confirmação"
          className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-50"
        >
          Integrar cópia
        </button>
      ) : null}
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
        const dot = activity[ws.id] ? ACTIVITY_DOT[activity[ws.id]!] : null;
        const isolatedLabel = ws.worktree
          ? `cópia isolada na branch ${ws.worktree.branch}${
              ws.worktree.baseBranch
                ? `, criada a partir de ${ws.worktree.baseBranch}`
                : ""
            }`
          : null;
        const details = [dot?.label, isolatedLabel].filter(Boolean).join("; ");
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
              title={details ? `${ws.title}: ${details}` : undefined}
              className="flex h-full min-w-0 items-center gap-1.5 px-2.5 disabled:opacity-45"
            >
              {dot || active ? (
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    dot ? dot.className : "bg-success"
                  }`}
                />
              ) : null}
              {isolatedLabel ? <IsolatedIcon /> : null}
              <span className="truncate">{ws.title}</span>
              {details ? <span className="sr-only">, {details}</span> : null}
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
          onBlur={(e) => {
            if (busy) return;
            const form = e.currentTarget;
            if (form.contains(e.relatedTarget)) return;
            window.setTimeout(() => {
              if (form.contains(document.activeElement)) return;
              onCancelNaming();
            }, 0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onCancelNaming();
            }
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
            placeholder={`Sessão ${workSessions.length + 1}`}
            className="h-full w-[8.5rem] bg-transparent px-2.5 text-xs font-medium text-fg outline-none placeholder:text-fg-muted/70 disabled:opacity-45"
          />
          <button
            type="button"
            disabled={busy}
            aria-pressed={newSessionIsolated}
            title="Cria uma cópia do projeto em outra pasta e branch, a partir do último commit. O agente desta sessão roda ao mesmo tempo que os outros."
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onNewSessionIsolatedChange(!newSessionIsolated)}
            className={`flex h-full items-center gap-1 border-l border-line px-2 transition disabled:opacity-45 ${
              newSessionIsolated
                ? "bg-accent/15 text-fg"
                : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
            }`}
          >
            <IsolatedIcon />
            Cópia isolada
          </button>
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
