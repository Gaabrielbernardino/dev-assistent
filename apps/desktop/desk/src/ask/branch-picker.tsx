import { useEffect, useId, useRef, useState } from "react";
import {
  listSessionBranches,
  type GitBranchInfo,
  type GitBranchList,
} from "@/lib/api";
import { LoadingLabel, SkeletonBranchRows, UiSpinner } from "./loading-ui";

function BranchIcon({ className }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={className}
    >
      <circle cx="6" cy="5" r="2.25" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="6" cy="19" r="2.25" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="18" cy="12" r="2.25" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M6 7.25v9.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M6 12h9.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BranchPicker({
  currentBranch,
  disabled,
  disabledReason,
  onChange,
}: {
  currentBranch: string | null | undefined;
  disabled?: boolean;
  /** Explica o bloqueio no tooltip. */
  disabledReason?: string | null;
  onChange: (branch: string) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<GitBranchList | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

  const summary = currentBranch?.trim() || "Branch";
  const locals =
    payload?.branches.filter((branch) => branch.scope === "local") ?? [];
  const remotes =
    payload?.branches.filter((branch) => branch.scope === "remote") ?? [];

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void listSessionBranches()
      .then((next) => {
        if (!cancelled) setPayload(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setPayload(null);
          setError(
            err instanceof Error ? err.message : "Falha ao listar branches",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, currentBranch]);

  async function onRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      setPayload(await listSessionBranches({ refresh: true }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao atualizar remotas",
      );
    } finally {
      setRefreshing(false);
    }
  }

  async function pickBranch(branch: GitBranchInfo) {
    if (disabled || switching || branch.current) {
      if (branch.current) setOpen(false);
      return;
    }
    if (branch.lockedByWorktree) {
      setError(
        `“${branch.name}” já está em uso noutro worktree. Escolha outra branch.`,
      );
      return;
    }
    const label =
      branch.scope === "remote"
        ? `${branch.name} (de ${branch.remoteRef ?? "remota"})`
        : branch.name;
    const ok = window.confirm(
      `Trocar para a branch “${label}”?${
        payload?.dirty
          ? "\n\nHá mudanças locais — a API deve recusar até commit/stash."
          : ""
      }`,
    );
    if (!ok) return;
    setSwitching(true);
    setError(null);
    try {
      await onChange(branch.name);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao trocar branch");
    } finally {
      setSwitching(false);
    }
  }

  function renderGroup(title: string, items: GitBranchInfo[]) {
    if (items.length === 0) return null;
    return (
      <div className="px-1.5 pb-1.5">
        <p className="px-2.5 pb-1.5 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
          {title}
        </p>
        <ul role="listbox" aria-label={title}>
          {items.map((branch) => {
            const active = branch.current || branch.name === currentBranch;
            const locked = Boolean(branch.lockedByWorktree);
            return (
              <li key={`${branch.scope}:${branch.remoteRef ?? branch.name}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={disabled || switching || locked}
                  title={
                    locked
                      ? `Em uso noutro worktree: ${branch.lockedByWorktree}`
                      : undefined
                  }
                  onClick={() => void pickBranch(branch)}
                  className={`ui-menu-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition duration-150 disabled:opacity-45 ${
                    active ? "text-fg ring-1 ring-fg/15" : "text-fg"
                  }`}
                  data-selected={active ? "true" : undefined}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono font-medium">
                      {branch.name}
                    </span>
                    {branch.scope === "remote" && branch.remoteRef ? (
                      <span className="block truncate text-[10px] text-fg-muted">
                        {branch.remoteRef}
                      </span>
                    ) : locked ? (
                      <span className="block truncate text-[10px] text-fg-muted">
                        worktree
                      </span>
                    ) : null}
                  </span>
                  {active ? (
                    <span className="shrink-0 text-[10px] text-fg-muted">
                      atual
                    </span>
                  ) : locked ? (
                    <span className="shrink-0 text-[10px] text-fg/40">
                      ocupada
                    </span>
                  ) : branch.scope === "remote" ? (
                    <span className="shrink-0 text-[10px] text-fg-muted">
                      remota
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        title={
          disabledReason
            ? disabledReason
            : currentBranch
            ? `Branch atual: ${currentBranch}`
            : "Escolher branch do projeto"
        }
        className={`inline-flex max-w-[14rem] items-center gap-1.5 ui-chip text-fg transition disabled:opacity-45 ${
          open
            ? "ui-chip-open"
            : "ui-chip-idle"
        }`}
      >
        <BranchIcon />
        <span className="truncate font-mono">
          {summary}
        </span>
      </button>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 top-[calc(100%+0.5rem)] z-[60] w-[min(22rem,calc(100vw-2rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden ui-popover"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 pb-1.5 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
              Branches
            </p>
            <button
              type="button"
              disabled={disabled || loading || refreshing || switching}
              onClick={() => void onRefresh()}
              className="rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-45"
              title="git fetch --all --prune e relistar"
            >
              <LoadingLabel loading={refreshing} loadingText="Atualizando…">
                Atualizar remotas
              </LoadingLabel>
            </button>
          </div>

          {payload?.dirty ? (
            <p className="mx-3.5 mb-1.5 rounded-lg bg-warning/12 px-2.5 py-1.5 text-[11px] text-warning">
              Working tree sujo — commit ou stash antes de trocar.
            </p>
          ) : null}

          <div className="max-h-72 overflow-y-auto pt-1">
            {loading && !payload ? <SkeletonBranchRows count={6} /> : null}
            {switching ? (
              <div className="flex items-center gap-2 border-b border-line px-3.5 py-2 text-[11px] text-fg-muted">
                <UiSpinner className="h-3 w-3" label="" />
                Trocando branch…
              </div>
            ) : null}
            {!loading && locals.length === 0 && remotes.length === 0 ? (
              <p className="px-3.5 py-3 text-xs text-fg-muted">
                Nenhuma branch encontrada. Confira o caminho local do projeto.
              </p>
            ) : null}
            {renderGroup("Locais", locals)}
            {renderGroup("Remotas", remotes)}
          </div>

          {error ? (
            <p className="border-t border-line px-3.5 py-2 text-[11px] text-danger">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
