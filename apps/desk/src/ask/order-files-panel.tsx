import { useEffect, useMemo, useState } from "react";
import { CornerDownRight } from "lucide-react";
import {
  getOrderChanges,
  getProjectTree,
  type ChangedFile,
  type Order,
  type OrderChanges,
  type ProjectTree,
} from "@/lib/api";
import {
  appendActivity,
  touchedFilesFromActivity,
  type ActivityEntry,
} from "./agent-activity";
import { LoadingLabel } from "./loading-ui";
import { ProjectFileTree } from "./project-file-tree";

const STATUS_LABEL: Record<ChangedFile["status"], string> = {
  added: "novo",
  modified: "edit",
  deleted: "del",
  renamed: "ren",
  copied: "copy",
  "type-changed": "tipo",
};

type FilesTab = "order" | "project";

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
  projectSlug,
  selectedPath = null,
  onSelectPath,
  onOpenProjectFile,
  refreshKey = 0,
}: {
  order: Order;
  projectSlug?: string | null;
  selectedPath?: string | null;
  /** Solicitação: abre diff do order. */
  onSelectPath?: (path: string | null) => void;
  /**
   * Projeto: abre arquivo (view → Editar → Salvar).
   * `changedInOrder` indica se o path está no diff da solicitação atual.
   */
  onOpenProjectFile?: (path: string, changedInOrder: boolean) => void;
  refreshKey?: number;
}) {
  const [tab, setTab] = useState<FilesTab>("order");
  const [changes, setChanges] = useState<OrderChanges | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [tree, setTree] = useState<ProjectTree | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState("");
  /** Pastas abertas na árvore — persiste ao sair/voltar da aba Projeto. */
  const [treeExpanded, setTreeExpanded] = useState<Set<string>>(
    () => new Set(),
  );

  const slug = projectSlug || order.projectSlug || null;

  useEffect(() => {
    setActivity(appendActivity([], order.agentProgress ?? null));
  }, [order.id]);

  useEffect(() => {
    setActivity((log) => appendActivity(log, order.agentProgress ?? null));
  }, [order.agentProgress]);

  useEffect(() => {
    let cancelled = false;
    const orderId = order.id;
    // Troca de solicitação: limpa lista antiga imediatamente.
    setChanges(null);
    setError(null);
    setLoading(true);

    async function load() {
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
        if (!cancelled) setLoading(false);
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

  useEffect(() => {
    if (tab !== "project" || !slug) return;
    let cancelled = false;
    setTreeLoading(true);
    void getProjectTree(slug)
      .then((next) => {
        if (cancelled) return;
        setTree(next);
        setTreeError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setTreeError(
          err instanceof Error ? err.message : "Falha ao listar o projeto",
        );
      })
      .finally(() => {
        if (!cancelled) setTreeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, slug, refreshKey]);

  const touched = touchedFilesFromActivity(activity, 12);
  const files = changes?.available ? changes.files : [];
  const changedSet = useMemo(
    () => new Set(files.map((f) => f.path)),
    [files],
  );
  const showLiveTouched =
    order.status === "running" && files.length === 0 && touched.length > 0;

  function pickOrder(path: string) {
    if (!onSelectPath) return;
    onSelectPath(selectedPath === path ? null : path);
  }

  function pickProject(path: string) {
    if (!onOpenProjectFile) return;
    if (selectedPath === path) {
      onSelectPath?.(null);
      return;
    }
    onOpenProjectFile(path, changedSet.has(path));
  }

  return (
    <aside
      aria-label="Arquivos"
      className="flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-line/70 bg-sidebar/80 backdrop-blur-xl lg:border-l lg:border-t-0"
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-line px-3 py-2.5 sm:px-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="ui-eyebrow">Arquivos</h2>
            <p className="mt-0.5 truncate text-[11px] text-fg-muted">
              {tab === "order"
                ? changes?.inherited
                  ? "Herdado da solicitação anterior"
                  : changes?.live
                    ? "Ao vivo no worktree"
                    : order.status === "running"
                      ? "Acompanhando o agente"
                      : "Alterados nesta solicitação"
                : "Todos os arquivos do projeto"}
            </p>
          </div>
          {tab === "order" && changes?.available ? (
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
          {tab === "project" && tree ? (
            <span className="shrink-0 rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-muted">
              {tree.total}
              {tree.truncated ? "+" : ""}
            </span>
          ) : null}
        </div>
        <div
          role="tablist"
          aria-label="Escopo dos arquivos"
          className="flex gap-1 rounded-lg bg-subtle/80 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "order"}
            onClick={() => setTab("order")}
            title={
              changes?.inherited
                ? "Arquivos herdados da solicitação que falhou / retomada"
                : undefined
            }
            className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              tab === "order"
                ? "bg-surface text-fg shadow-sm"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Solicitação
            {changes?.inherited ? (
              <CornerDownRight
                size={12}
                strokeWidth={2}
                className="text-accent"
                aria-label="Diff herdado"
              />
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "project"}
            onClick={() => setTab("project")}
            disabled={!slug}
            className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
              tab === "project"
                ? "bg-surface text-fg shadow-sm"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Projeto
          </button>
        </div>
        {tab === "project" ? (
          <input
            type="search"
            value={treeFilter}
            onChange={(e) => setTreeFilter(e.target.value)}
            placeholder="Filtrar…"
            className="w-full rounded-md border border-line bg-canvas px-2 py-1.5 font-mono text-[11px] text-fg outline-none placeholder:text-fg/35 focus:border-fg/25"
          />
        ) : null}
      </div>

      <div className="history-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-2.5">
        {tab === "order" ? (
          <>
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

            {changes?.inherited && changes.available ? (
              <p className="mx-1 mb-2 flex items-start gap-1.5 rounded-lg border border-accent/20 bg-accent/8 px-2.5 py-2 text-[11px] leading-snug text-fg/80">
                <CornerDownRight
                  size={13}
                  strokeWidth={2}
                  className="mt-0.5 shrink-0 text-accent"
                  aria-hidden
                />
                <span>
                  Diff acumulado com a solicitação anterior (retry / failover).
                </span>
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
                        onClick={() => pickOrder(file.path)}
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
                            <span className="text-success">
                              +{file.additions}
                            </span>
                          ) : null}
                          {file.deletions != null ? (
                            <span className="text-danger">
                              {file.additions != null ? " " : ""}-
                              {file.deletions}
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
                <p className="text-sm font-medium text-fg">
                  Nenhum arquivo ainda
                </p>
                <p className="max-w-[14rem] text-[11px] leading-relaxed text-fg-muted">
                  {changes?.reason ||
                    (order.status === "running"
                      ? "Quando o agente tocar o worktree, a lista aparece aqui."
                      : "Esta solicitação ainda não deixou alterações rastreadas.")}
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            {treeLoading && !tree ? (
              <p className="px-2 py-6 text-center text-xs text-fg-muted">
                <LoadingLabel loading loadingText="Lendo projeto…">
                  Carregando
                </LoadingLabel>
              </p>
            ) : null}
            {treeError ? (
              <p className="mx-1 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-xs text-danger">
                {treeError}
              </p>
            ) : null}
            {!treeLoading && !treeError && tree ? (
              <>
                <ProjectFileTree
                  paths={tree.files}
                  dirs={tree.dirs ?? []}
                  ignoredPaths={tree.ignored ?? []}
                  selectedPath={selectedPath}
                  filter={treeFilter}
                  expandedPaths={treeExpanded}
                  onExpandedChange={setTreeExpanded}
                  onOpenFile={pickProject}
                />
                {tree.truncated ? (
                  <p className="mt-2 px-2 text-[10px] text-fg-muted">
                    Lista truncada (muitos arquivos). Use o filtro.
                  </p>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
