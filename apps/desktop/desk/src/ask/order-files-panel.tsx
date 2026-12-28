import { useEffect, useMemo, useState } from "react";
import {
  CornerDownRight,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import {
  getOrderChanges,
  getProjectTree,
  type ChangedFile,
  type ChangedFileStatus,
  type Order,
  type OrderChanges,
  type ProjectTree,
} from "@/lib/api";
import AIFileTree, {
  type ChangedFile as TreeChangedFile,
  type FileChangeStatus,
} from "@/components/ui/kokonut-ai-file-tree";
import {
  appendActivity,
  touchedFilesFromActivity,
  type ActivityEntry,
} from "./agent-activity";
import { LoadingLabel } from "./loading-ui";
import { ProjectFileTree } from "./project-file-tree";

type FilesTab = "order" | "project";

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/");
}

function toTreeStatus(status: ChangedFileStatus): FileChangeStatus {
  if (status === "added") return "added";
  if (status === "deleted") return "deleted";
  if (status === "renamed" || status === "copied") return "renamed";
  return "modified";
}

function toTreeFiles(
  files: ChangedFile[],
  writingPaths: Set<string>,
): TreeChangedFile[] {
  return files.map((file) => {
    const path = normalizePath(file.path);
    return {
      path,
      status: toTreeStatus(file.status),
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0,
      writing: writingPaths.has(path) || writingPaths.has(file.path),
    };
  });
}

export function OrderFilesPanel({
  order = null,
  projectSlug,
  workSessionId = null,
  selectedPath = null,
  onSelectPath,
  onOpenProjectFile,
  refreshKey = 0,
  collapsed = false,
  onCollapsedChange,
}: {
  order?: Order | null;
  projectSlug?: string | null;
  /** Sessão cuja pasta (projeto ou cópia isolada) aparece na aba Projeto. */
  workSessionId?: string | null;
  selectedPath?: string | null;
  /** Solicitação: abre diff do order. */
  onSelectPath?: (path: string | null) => void;
  /**
   * Projeto: abre arquivo (view → Editar → Salvar).
   * `changedInOrder` indica se o path está no diff da solicitação atual.
   */
  onOpenProjectFile?: (path: string, changedInOrder: boolean) => void;
  refreshKey?: number;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}) {
  const [tab, setTab] = useState<FilesTab>(() => (order ? "order" : "project"));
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

  const slug = projectSlug || order?.projectSlug || null;

  // Sem solicitação em foco: fica na aba Projeto (árvore do repo).
  useEffect(() => {
    if (!order && tab === "order") setTab("project");
  }, [order, tab]);

  useEffect(() => {
    if (!order) {
      setActivity([]);
      return;
    }
    setActivity(appendActivity([], order.agentProgress ?? null));
  }, [order?.id]);

  useEffect(() => {
    if (!order) return;
    setActivity((log) => appendActivity(log, order.agentProgress ?? null));
  }, [order?.agentProgress]);

  useEffect(() => {
    if (!order) {
      setChanges(null);
      setError(null);
      setLoading(false);
      return;
    }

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
  }, [order?.id, order?.status, order?.updatedAt, refreshKey]);

  useEffect(() => {
    if (tab !== "project" || !slug) return;
    let cancelled = false;
    setTreeLoading(true);
    void getProjectTree(slug, workSessionId)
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
  }, [tab, slug, workSessionId, refreshKey]);

  const touched = touchedFilesFromActivity(activity, 12);
  const files = changes?.available ? changes.files : [];
  const changedSet = useMemo(
    () => new Set(files.map((f) => f.path)),
    [files],
  );
  const writingPaths = useMemo(() => {
    const set = new Set<string>();
    for (const file of touched) {
      if (file.writing) set.add(normalizePath(file.path));
    }
    return set;
  }, [touched]);
  const treeFiles = useMemo(
    () => toTreeFiles(files, writingPaths),
    [files, writingPaths],
  );
  /** Prévia ao vivo: só write/edit/delete — leituras não entram na árvore. */
  const liveTreeFiles = useMemo<TreeChangedFile[]>(
    () =>
      touched
        .filter((file) => file.writing)
        .map((file) => ({
          path: normalizePath(file.path),
          status: "modified" as const,
          additions: 0,
          deletions: 0,
          writing: true,
        })),
    [touched],
  );
  const showLiveTouched =
    order?.status === "running" &&
    files.length === 0 &&
    liveTreeFiles.length > 0;

  function pickOrder(path: string) {
    if (!onSelectPath) return;
    const next = normalizePath(path);
    const current = selectedPath ? normalizePath(selectedPath) : null;
    onSelectPath(current === next ? null : next);
  }

  function pickProject(path: string) {
    if (!onOpenProjectFile) return;
    if (selectedPath === path) {
      onSelectPath?.(null);
      return;
    }
    onOpenProjectFile(path, changedSet.has(path));
  }

  if (collapsed) {
    return (
      <aside
        aria-label="Arquivos"
        className="flex min-h-0 min-w-0 flex-row items-center justify-between gap-2 border-t border-line/70 bg-sidebar/80 px-2 py-1.5 backdrop-blur-xl lg:flex-col lg:justify-start lg:border-l lg:border-t-0 lg:px-1.5 lg:py-2.5"
      >
        <button
          type="button"
          className="ui-icon-btn"
          aria-expanded={false}
          aria-label="Expandir arquivos"
          title="Expandir arquivos"
          onClick={() => onCollapsedChange?.(false)}
        >
          <PanelRightOpen size={16} strokeWidth={1.75} aria-hidden />
        </button>
        <span
          className="ui-eyebrow truncate lg:[writing-mode:vertical-rl] lg:rotate-180"
          aria-hidden
        >
          Arquivos
        </span>
      </aside>
    );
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
                ? !order
                  ? "Nenhuma solicitação em foco"
                  : changes?.inherited
                    ? "Herdado da solicitação anterior"
                    : changes?.live
                      ? "Ao vivo no worktree"
                      : order.status === "running"
                        ? "Acompanhando o agente"
                        : "Alterados nesta solicitação"
                : "Todos os arquivos do projeto"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {tab === "order" && changes?.available ? (
              <span className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-muted">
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
              <span className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-muted">
                {tree.total}
                {tree.truncated ? "+" : ""}
              </span>
            ) : null}
            <button
              type="button"
              className="ui-icon-btn"
              aria-expanded={true}
              aria-label="Recolher arquivos"
              title="Recolher arquivos"
              onClick={() => onCollapsedChange?.(true)}
            >
              <PanelRightClose size={16} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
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
            disabled={!order}
            title={
              !order
                ? "Escolha ou envie uma solicitação para ver o diff"
                : changes?.inherited
                  ? "Arquivos herdados da solicitação que falhou / retomada"
                  : undefined
            }
            className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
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
            {!order ? (
              <div className="mx-1 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-8 text-center">
                <p className="text-sm font-medium text-fg">
                  Sem solicitação em foco
                </p>
                <p className="max-w-[14rem] text-[11px] leading-relaxed text-fg-muted">
                  Envie ou escolha uma solicitação para ver o diff. A aba
                  Projeto lista o repositório a qualquer momento.
                </p>
              </div>
            ) : null}

            {order && loading && !changes ? (
              <p className="px-2 py-6 text-center text-xs text-fg-muted">
                <LoadingLabel loading loadingText="Lendo alterações…">
                  Carregando
                </LoadingLabel>
              </p>
            ) : null}

            {order && error ? (
              <p className="mx-1 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-xs text-danger">
                {error}
              </p>
            ) : null}

            {order && changes?.inherited && changes.available ? (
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

            {order && showLiveTouched ? (
              <AIFileTree
                className="max-w-none"
                files={liveTreeFiles}
                selected={selectedPath ? normalizePath(selectedPath) : null}
                onSelect={pickOrder}
              />
            ) : null}

            {order && !showLiveTouched && files.length > 0 ? (
              <AIFileTree
                className="max-w-none"
                files={treeFiles}
                selected={selectedPath ? normalizePath(selectedPath) : null}
                onSelect={pickOrder}
              />
            ) : null}

            {order &&
            !loading &&
            !error &&
            !showLiveTouched &&
            files.length === 0 ? (
              <div className="mx-1 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-8 text-center">
                <p className="text-sm font-medium text-fg">
                  Nenhum arquivo ainda
                </p>
                <p className="max-w-[14rem] text-[11px] leading-relaxed text-fg-muted">
                  {changes?.reason ||
                    (order.status === "running"
                      ? "Quando o agente editar, adicionar ou remover arquivos, a lista aparece aqui."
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
