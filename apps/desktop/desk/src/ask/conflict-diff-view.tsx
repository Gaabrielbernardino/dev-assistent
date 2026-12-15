import { useEffect, useMemo, useState } from "react";
import {
  abortSessionConflicts,
  continueSessionConflicts,
  getSessionConflictFile,
  getSessionConflicts,
  resolveSessionConflict,
  type ConflictBlockChoice,
  type ConflictFileView,
  type ConflictStatus,
} from "@/lib/api";

function SideBlock({
  label,
  text,
  tone,
}: {
  label: string;
  text: string;
  tone: "ours" | "theirs";
}) {
  return (
    <div
      className={`min-w-0 flex-1 overflow-hidden rounded-md border ${
        tone === "ours"
          ? "border-success/30 bg-success/8"
          : "border-accent/30 bg-accent/8"
      }`}
    >
      <p className="border-b border-line/50 px-2 py-1 font-mono text-[10px] uppercase tracking-wide text-fg-muted">
        {label}
      </p>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all px-2 py-1.5 font-mono text-[12px] leading-5 text-fg/90">
        {text || "(vazio)"}
      </pre>
    </div>
  );
}

export function ConflictDiffView({
  initialPath,
  onClose,
  onResolved,
}: {
  initialPath?: string | null;
  onClose: () => void;
  onResolved?: () => void;
}) {
  const [status, setStatus] = useState<ConflictStatus | null>(null);
  const [path, setPath] = useState<string | null>(initialPath ?? null);
  const [file, setFile] = useState<ConflictFileView | null>(null);
  const [choices, setChoices] = useState<Record<string, ConflictBlockChoice>>(
    {},
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const conflictIds = useMemo(
    () =>
      (file?.segments || [])
        .filter((s) => s.kind === "conflict")
        .map((s) => (s.kind === "conflict" ? s.id : 0)),
    [file],
  );

  const allChosen =
    conflictIds.length > 0 &&
    conflictIds.every((id) => Boolean(choices[String(id)]));

  async function refreshStatus(preferredPath?: string | null) {
    const next = await getSessionConflicts();
    setStatus(next);
    const files = next.files.map((f) => f.path);
    if (files.length === 0) {
      setPath(null);
      setFile(null);
      return next;
    }
    const pick =
      (preferredPath && files.includes(preferredPath) && preferredPath) ||
      (path && files.includes(path) && path) ||
      files[0]!;
    setPath(pick);
    return next;
  }

  async function loadFile(target: string) {
    setLoading(true);
    setError(null);
    try {
      const view = await getSessionConflictFile(target);
      setFile(view);
      const initial: Record<string, ConflictBlockChoice> = {};
      for (const segment of view.segments) {
        if (segment.kind === "conflict") {
          initial[String(segment.id)] = "ours";
        }
      }
      setChoices(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao ler conflito");
      setFile(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await refreshStatus(initialPath);
        if (cancelled) return;
        const first =
          (initialPath &&
            next.files.some((f) => f.path === initialPath) &&
            initialPath) ||
          next.files[0]?.path ||
          null;
        if (first) await loadFile(first);
        else setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Falha ao listar conflitos",
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // só na montagem / initialPath
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPath]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function selectFile(nextPath: string) {
    setPath(nextPath);
    await loadFile(nextPath);
  }

  async function applyBlocks() {
    if (!path || !file?.hasMarkers) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await resolveSessionConflict({
        path,
        blockChoices: choices,
      });
      setStatus(result.status);
      setNotice(`Resolvido: ${path}`);
      onResolved?.();
      if (result.status.files.length === 0) {
        setFile(null);
        setPath(null);
      } else {
        const nextPath = result.status.files[0]!.path;
        setPath(nextPath);
        await loadFile(nextPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao resolver");
    } finally {
      setBusy(false);
    }
  }

  async function applyWhole(choice: "ours" | "theirs") {
    if (!path) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await resolveSessionConflict({ path, choice });
      setStatus(result.status);
      setNotice(`Arquivo com --${choice}: ${path}`);
      onResolved?.();
      if (result.status.files.length === 0) {
        setFile(null);
        setPath(null);
      } else {
        const nextPath = result.status.files[0]!.path;
        setPath(nextPath);
        await loadFile(nextPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao resolver");
    } finally {
      setBusy(false);
    }
  }

  async function onContinue() {
    setBusy(true);
    setError(null);
    try {
      const result = await continueSessionConflicts();
      setStatus(result.status);
      setNotice(result.summary);
      onResolved?.();
      if (!result.status.inProgress && result.status.files.length === 0) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao continuar");
    } finally {
      setBusy(false);
    }
  }

  async function onAbort() {
    setBusy(true);
    setError(null);
    try {
      const result = await abortSessionConflicts();
      setStatus(result.status);
      setNotice(result.summary);
      onResolved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao abortar");
    } finally {
      setBusy(false);
    }
  }

  const kindLabel =
    status?.kind === "rebase"
      ? "Rebase"
      : status?.kind === "cherry-pick"
        ? "Cherry-pick"
        : status?.kind === "merge"
          ? "Merge"
          : "Conflito";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-surface/70 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="min-w-0">
          <p className="ui-eyebrow">Resolver conflito · {kindLabel}</p>
          <p
            className="mt-0.5 truncate font-mono text-sm font-medium text-fg"
            title={path || undefined}
          >
            {path || "Nenhum arquivo em conflito"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || (status?.files.length ?? 0) > 0}
            onClick={() => void onContinue()}
            className="ui-btn ui-btn-sm border border-success/30 bg-success/15 text-success hover:bg-success/25 disabled:opacity-45"
          >
            Continuar {kindLabel.toLowerCase()}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onAbort()}
            className="ui-btn ui-btn-sm border border-danger/25 bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-45"
          >
            Abortar
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ui-btn ui-btn-sm shrink-0 border border-line bg-subtle text-fg hover:bg-[var(--glass-hover)]"
          >
            Fechar
          </button>
        </div>
      </div>

      {(status?.files.length ?? 0) > 0 ? (
        <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-line/60 px-4 py-2 sm:px-6">
          {status!.files.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => void selectFile(item.path)}
              className={`shrink-0 rounded-md border px-2 py-1 font-mono text-[11px] transition ${
                item.path === path
                  ? "border-danger/40 bg-danger/15 text-danger"
                  : "border-line bg-subtle text-fg-muted hover:bg-[var(--glass-hover)]"
              }`}
              title={item.path}
            >
              <span className="mr-1 opacity-70">{item.xy}</span>
              {item.path.split("/").pop()}
            </button>
          ))}
        </div>
      ) : null}

      <div className="history-scroll min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="px-6 py-10 text-sm text-fg-muted">
            Carregando conflito…
          </p>
        ) : null}
        {error ? (
          <p className="mx-4 my-4 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-6">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="mx-4 my-3 rounded-lg border border-success/25 bg-success/8 px-3 py-2 text-sm text-success sm:mx-6">
            {notice}
          </p>
        ) : null}

        {!loading && !path ? (
          <div className="px-6 py-10">
            <p className="text-sm text-fg">
              Conflitos resolvidos. Clique em Continuar para fechar o{" "}
              {kindLabel.toLowerCase()}.
            </p>
          </div>
        ) : null}

        {file?.binary ? (
          <div className="space-y-3 px-6 py-8">
            <p className="text-sm text-fg-muted">
              Arquivo binário — escolha a versão inteira.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyWhole("ours")}
                className="ui-btn ui-btn-sm border border-success/30 bg-success/15 text-success"
              >
                Manter local (ours)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyWhole("theirs")}
                className="ui-btn ui-btn-sm border border-accent/30 bg-accent/15 text-accent"
              >
                Aceitar remote (theirs)
              </button>
            </div>
          </div>
        ) : null}

        {file && !file.binary && !file.hasMarkers ? (
          <div className="space-y-3 px-6 py-8">
            <p className="text-sm text-fg-muted">
              Sem marcadores no working tree — escolha a versão do git.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyWhole("ours")}
                className="ui-btn ui-btn-sm border border-success/30 bg-success/15 text-success"
              >
                Manter local (ours)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyWhole("theirs")}
                className="ui-btn ui-btn-sm border border-accent/30 bg-accent/15 text-accent"
              >
                Aceitar remote (theirs)
              </button>
            </div>
          </div>
        ) : null}

        {file && !file.binary && file.hasMarkers ? (
          <div className="space-y-4 px-4 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const next: Record<string, ConflictBlockChoice> = {};
                  for (const id of conflictIds) next[String(id)] = "ours";
                  setChoices(next);
                }}
                className="ui-btn ui-btn-sm border border-line bg-subtle text-fg"
              >
                Todos local
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const next: Record<string, ConflictBlockChoice> = {};
                  for (const id of conflictIds) next[String(id)] = "theirs";
                  setChoices(next);
                }}
                className="ui-btn ui-btn-sm border border-line bg-subtle text-fg"
              >
                Todos remote
              </button>
              <button
                type="button"
                disabled={busy || !allChosen}
                onClick={() => void applyBlocks()}
                className="ui-btn ui-btn-sm border border-success/30 bg-success/15 text-success disabled:opacity-45"
              >
                Aplicar escolhas e stage
              </button>
            </div>

            {file.segments.map((segment, index) => {
              if (segment.kind === "text") {
                if (!segment.text.trim()) return null;
                return (
                  <pre
                    key={`t-${index}`}
                    className="whitespace-pre-wrap break-all rounded-md border border-line/50 bg-subtle/40 px-3 py-2 font-mono text-[12px] leading-5 text-fg/80"
                  >
                    {segment.text}
                  </pre>
                );
              }

              const key = String(segment.id);
              const choice = choices[key] || "ours";
              return (
                <div
                  key={`c-${segment.id}`}
                  className="overflow-hidden rounded-lg border border-danger/30 bg-danger/5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-danger/20 px-3 py-2">
                    <p className="text-xs font-medium text-danger">
                      Conflito #{segment.id}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ["ours", "Local"],
                          ["theirs", "Remote"],
                          ["both", "Ambos"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setChoices((prev) => ({ ...prev, [key]: value }))
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] transition ${
                            choice === value
                              ? value === "ours"
                                ? "border-success/40 bg-success/20 text-success"
                                : value === "theirs"
                                  ? "border-accent/40 bg-accent/20 text-accent"
                                  : "border-fg/30 bg-fg/10 text-fg"
                              : "border-line bg-subtle text-fg-muted"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 p-3 lg:flex-row">
                    <SideBlock
                      label={`Local · ${segment.oursLabel}`}
                      text={segment.ours}
                      tone="ours"
                    />
                    <SideBlock
                      label={`Remote · ${segment.theirsLabel}`}
                      text={segment.theirs}
                      tone="theirs"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
