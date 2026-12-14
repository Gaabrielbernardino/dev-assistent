import { useEffect, useState } from "react";
import {
  getOrderChanges,
  type ChangedFile,
  type Order,
  type OrderChanges,
} from "@/lib/api";
import {
  appendActivity,
  touchedFilesFromActivity,
  type ActivityEntry,
} from "./agent-activity";
import { LoadingLabel } from "./loading-ui";

const STATUS_LABEL: Record<ChangedFile["status"], string> = {
  added: "novo",
  modified: "edit",
  deleted: "del",
  renamed: "ren",
  copied: "copy",
  "type-changed": "tipo",
};

function fileName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || path;
}

function statusTone(status: ChangedFile["status"]): string {
  if (status === "added") return "text-success";
  if (status === "deleted") return "text-danger";
  if (status === "renamed" || status === "copied") return "text-accent";
  return "text-fg-muted";
}

export function OrderFilesPanel({
  order,
  selectedPath = null,
  onSelectPath,
  refreshKey = 0,
}: {
  order: Order;
  selectedPath?: string | null;
  onSelectPath?: (path: string | null) => void;
  /** Incrementa após save na mesa para refetch da lista. */
  refreshKey?: number;
}) {
  const [changes, setChanges] = useState<OrderChanges | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);

  useEffect(() => {
    setActivity(appendActivity([], order.agentProgress ?? null));
  }, [order.id]);

  useEffect(() => {
    setActivity((log) => appendActivity(log, order.agentProgress ?? null));
  }, [order.agentProgress]);

  useEffect(() => {
    let cancelled = false;
    const orderId = order.id;
    let first = true;

    async function load() {
      if (first) setLoading(true);
      try {
        const next = await getOrderChanges(orderId);
        if (cancelled) return;
        setChanges(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Falha ao listar arquivos",
        );
      } finally {
        if (!cancelled && first) {
          first = false;
          setLoading(false);
        }
      }
    }

    void load();
    const shouldPoll = order.status === "running";
    const timer = shouldPoll
      ? window.setInterval(() => void load(), 4000)
      : undefined;
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [order.id, order.status, order.updatedAt, refreshKey]);

  const touched = touchedFilesFromActivity(activity, 12);
  const files = changes?.available ? changes.files : [];
  const showLiveTouched =
    order.status === "running" && files.length === 0 && touched.length > 0;

  function pick(path: string) {
    if (!onSelectPath) return;
    // Sempre abre no centro; Fechar / segundo clique no mesmo fecha.
    onSelectPath(selectedPath === path ? null : path);
  }

  return (
    <aside
      aria-label="Arquivos do pedido"
      className="flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-line/70 bg-sidebar/80 backdrop-blur-xl lg:border-l lg:border-t-0"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5 sm:px-3.5">
        <div className="min-w-0">
          <h2 className="ui-eyebrow">Arquivos</h2>
          <p className="mt-0.5 truncate text-[11px] text-fg-muted">
            {changes?.live
              ? "Ao vivo no worktree"
              : order.status === "running"
                ? "Acompanhando o agente"
                : "Alterados neste pedido"}
          </p>
        </div>
        {changes?.available ? (
          <span className="shrink-0 rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-muted">
            {changes.total}
            {changes.additions || changes.deletions ? (
              <span className="ml-1">
                <span className="text-success">+{changes.additions}</span>
                <span className="text-danger"> -{changes.deletions}</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </div>

      <div className="history-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-2.5">
        {loading && !changes ? (
          <p className="px-2 py-6 text-center text-xs text-fg-muted">
            <LoadingLabel loading loadingText="Lendo alterações…">
              Carregando
            </LoadingLabel>
          </p>
        ) : null}

        {error ? (
          <p className="mx-1 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        ) : null}

        {showLiveTouched ? (
          <ul className="space-y-0.5">
            {touched.map((file) => (
              <li key={file.path}>
                <div className="flex items-center gap-2 rounded-lg px-2.5 py-2">
                  <span
                    aria-hidden
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      file.writing ? "bg-accent" : "bg-fg/35"
                    }`}
                  />
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg/80"
                    title={file.path}
                  >
                    {fileName(file.path)}
                  </span>
                  <span className="shrink-0 text-[10px] text-fg/40">
                    {file.writing ? "alterando" : "lendo"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {!showLiveTouched && files.length > 0 ? (
          <ul className="space-y-0.5">
            {files.map((file) => {
              const selected = selectedPath === file.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => pick(file.path)}
                    className={`ui-menu-item flex w-full items-start gap-2 px-2.5 py-2 text-left transition ${
                      selected ? "ring-1 ring-fg/15" : ""
                    }`}
                    data-selected={selected ? "true" : undefined}
                    title={file.path}
                  >
                    <span
                      className={`mt-0.5 shrink-0 font-mono text-[10px] font-semibold uppercase ${statusTone(file.status)}`}
                    >
                      {STATUS_LABEL[file.status]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-fg">
                        {fileName(file.path)}
                      </span>
                      <span className="mt-0.5 block truncate font-mono text-[10px] text-fg-muted">
                        {file.path}
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 font-mono text-[10px] tabular-nums text-fg-muted">
                      {file.additions != null ? (
                        <span className="text-success">+{file.additions}</span>
                      ) : null}
                      {file.deletions != null ? (
                        <span className="text-danger">
                          {file.additions != null ? " " : ""}-{file.deletions}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {!loading && !error && !showLiveTouched && files.length === 0 ? (
          <div className="mx-1 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-8 text-center">
            <p className="text-sm font-medium text-fg">Nenhum arquivo ainda</p>
            <p className="max-w-[14rem] text-[11px] leading-relaxed text-fg-muted">
              {changes?.reason ||
                (order.status === "running"
                  ? "Quando o agente tocar o worktree, a lista aparece aqui."
                  : "Este pedido ainda não deixou alterações rastreadas.")}
            </p>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
