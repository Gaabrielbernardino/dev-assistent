import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  TreeFolder,
  TreeItem,
  TreeList,
  TreeView,
} from "@/components/ui/animated-file-tree";
import { ProjectEntryIcon } from "./project-entry-icon";

export type FileTreeNode = {
  /** Segmento visível (pode ser "docs / projeto" se comprimido). */
  label: string;
  /** Caminho relativo da pasta ou arquivo. */
  path: string;
  kind: "dir" | "file";
  children?: FileTreeNode[];
  /** Coberto por .gitignore (ou ancestral ignorado). */
  ignored?: boolean;
};

type MutableNode = {
  name: string;
  path: string;
  kind: "dir" | "file";
  children: Map<string, MutableNode>;
};

function ensureDir(parent: MutableNode, name: string): MutableNode {
  let node = parent.children.get(name);
  if (!node) {
    const nextPath = parent.path ? `${parent.path}/${name}` : name;
    node = {
      name,
      path: nextPath,
      kind: "dir",
      children: new Map(),
    };
    parent.children.set(name, node);
  }
  return node;
}

function isIgnoredPath(path: string, ignored: Set<string>): boolean {
  if (ignored.has(path)) return true;
  for (const rule of ignored) {
    if (path === rule || path.startsWith(`${rule}/`)) return true;
  }
  return false;
}

/**
 * Monta árvore a partir de arquivos + pastas (vazias/shallow).
 * Pastas com um único filho-pasta são comprimidas (estilo Explorer: `docs / projeto`).
 */
export function buildFileTree(
  filePaths: string[],
  dirPaths: string[] = [],
  ignored: Set<string> = new Set(),
): FileTreeNode[] {
  const root: MutableNode = {
    name: "",
    path: "",
    kind: "dir",
    children: new Map(),
  };

  for (const raw of dirPaths) {
    const parts = raw.replace(/\\/g, "/").split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let cursor = root;
    for (const part of parts) {
      cursor = ensureDir(cursor, part);
    }
  }

  for (const raw of filePaths) {
    const parts = raw.replace(/\\/g, "/").split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const isLast = i === parts.length - 1;
      if (isLast) {
        cursor.children.set(part, {
          name: part,
          path: parts.join("/"),
          kind: "file",
          children: new Map(),
        });
      } else {
        cursor = ensureDir(cursor, part);
      }
    }
  }

  function compress(node: MutableNode): FileTreeNode {
    if (node.kind === "file") {
      return {
        label: node.name,
        path: node.path,
        kind: "file",
        ignored: isIgnoredPath(node.path, ignored),
      };
    }

    let labelParts = [node.name];
    let current = node;
    while (current.children.size === 1) {
      const only = [...current.children.values()][0]!;
      if (only.kind !== "dir") break;
      labelParts.push(only.name);
      current = only;
    }

    const children = [...current.children.values()]
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map(compress);

    return {
      label: labelParts.filter(Boolean).join(" / "),
      path: current.path,
      kind: "dir",
      children,
      ignored: isIgnoredPath(current.path, ignored),
    };
  }

  return [...root.children.values()]
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .map(compress);
}

function collectDirPaths(nodes: FileTreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.kind === "dir") {
      out.push(node.path);
      if (node.children) collectDirPaths(node.children, out);
    }
  }
  return out;
}

function ancestorsOf(filePath: string): string[] {
  const parts = filePath.replace(/\\/g, "/").split("/").filter(Boolean);
  const dirs: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    dirs.push(parts.slice(0, i).join("/"));
  }
  return dirs;
}

function renderNode(
  node: FileTreeNode,
  expanded: Set<string>,
  onToggle: (path: string, open: boolean) => void,
): ReactNode {
  if (node.kind === "dir") {
    const open = expanded.has(node.path);
    return (
      <TreeFolder
        key={`d:${node.path}`}
        id={`dir:${node.path}`}
        label={node.label}
        leading={
          <ProjectEntryIcon
            path={node.path}
            label={node.label}
            kind="dir"
            open={open}
          />
        }
        expanded={open}
        onExpandedChange={(next) => onToggle(node.path, next)}
        className={node.ignored ? "opacity-55" : undefined}
        title={node.ignored ? `${node.path} (gitignore)` : node.path}
      >
        {(node.children ?? []).map((child) =>
          renderNode(child, expanded, onToggle),
        )}
      </TreeFolder>
    );
  }

  return (
    <TreeItem
      key={`f:${node.path}`}
      id={node.path}
      label={node.label}
      leading={
        <ProjectEntryIcon
          path={node.path}
          label={node.label}
          kind="file"
        />
      }
      badge={node.ignored ? "ignore" : undefined}
      badgeClassName={
        node.ignored
          ? "bg-transparent px-0 font-mono text-[9px] italic normal-case tracking-normal text-fg/35"
          : undefined
      }
      className={node.ignored ? "opacity-55" : undefined}
      title={node.ignored ? `${node.path} (gitignore)` : node.path}
    />
  );
}

export function ProjectFileTree({
  paths,
  dirs = [],
  ignoredPaths,
  selectedPath = null,
  filter = "",
  onOpenFile,
  expandedPaths,
  onExpandedChange,
}: {
  paths: string[];
  dirs?: string[];
  ignoredPaths?: Iterable<string>;
  selectedPath?: string | null;
  filter?: string;
  onOpenFile: (path: string) => void;
  /** Pastas abertas (controlado pelo painel para não resetar ao trocar aba). */
  expandedPaths?: Set<string>;
  onExpandedChange?: (next: Set<string>) => void;
}) {
  const ignoredSet = useMemo(
    () => new Set(ignoredPaths ?? []),
    [ignoredPaths],
  );

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return { files: paths, dirs };
    return {
      files: paths.filter((p) => p.toLowerCase().includes(q)),
      dirs: dirs.filter((p) => p.toLowerCase().includes(q)),
    };
  }, [paths, dirs, filter]);

  const roots = useMemo(
    () => buildFileTree(filtered.files, filtered.dirs, ignoredSet),
    [filtered, ignoredSet],
  );

  const [localExpanded, setLocalExpanded] = useState<Set<string>>(
    () => new Set(),
  );
  const expanded = expandedPaths ?? localExpanded;
  const treeRootRef = useRef<HTMLDivElement | null>(null);
  const onExpandedChangeRef = useRef(onExpandedChange);
  onExpandedChangeRef.current = onExpandedChange;

  const commitExpanded = useCallback(
    (next: Set<string>) => {
      if (onExpandedChangeRef.current) onExpandedChangeRef.current(next);
      else setLocalExpanded(next);
    },
    [],
  );

  // Só auto-abre: ancestrais do arquivo aberto no diff/editor.
  useEffect(() => {
    if (!selectedPath) return;
    const prev = expandedPaths ?? localExpanded;
    const next = new Set(prev);
    let changed = false;
    for (const dir of ancestorsOf(selectedPath)) {
      if (!next.has(dir)) {
        next.add(dir);
        changed = true;
      }
    }
    for (const root of roots) {
      if (
        root.kind === "dir" &&
        (selectedPath === root.path ||
          selectedPath.startsWith(`${root.path}/`)) &&
        !next.has(root.path)
      ) {
        next.add(root.path);
        changed = true;
      }
    }
    if (changed) commitExpanded(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao arquivo aberto
  }, [selectedPath]);

  // Filtro: abre pastas do resultado (sem fechar o que o usuário abriu).
  useEffect(() => {
    if (!filter.trim()) return;
    const prev = expandedPaths ?? localExpanded;
    const next = new Set(prev);
    for (const p of collectDirPaths(roots)) next.add(p);
    commitExpanded(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao digitar filtro
  }, [filter, roots]);

  useEffect(() => {
    if (!selectedPath || !treeRootRef.current) return;
    const escape =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape
        : (value: string) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    let cancelled = false;
    const outer = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled || !treeRootRef.current) return;
        const el = treeRootRef.current.querySelector(
          `[data-tree-item="true"][data-tree-id="${escape(selectedPath)}"]`,
        );
        el?.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: "auto",
        });
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outer);
    };
  }, [selectedPath, expanded]);

  const setFolderOpen = useCallback(
    (path: string, open: boolean) => {
      const prev = expandedPaths ?? localExpanded;
      const next = new Set(prev);
      if (open) next.add(path);
      else next.delete(path);
      commitExpanded(next);
    },
    [commitExpanded, expandedPaths, localExpanded],
  );

  const collapseAll = useCallback(() => {
    commitExpanded(new Set());
  }, [commitExpanded]);

  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;

  const handleSelect = useCallback((id: string) => {
    if (id.startsWith("dir:")) return;
    onOpenFileRef.current(id);
  }, []);

  const treeNodes = useMemo(
    () => roots.map((node) => renderNode(node, expanded, setFolderOpen)),
    [roots, expanded, setFolderOpen],
  );

  if (roots.length === 0) {
    return (
      <div className="mx-1 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-8 text-center">
        <p className="text-sm font-medium text-fg">Nenhum arquivo</p>
        <p className="max-w-[14rem] text-[11px] leading-relaxed text-fg-muted">
          {filter.trim()
            ? "Nada combina com o filtro."
            : "Pasta do projeto vazia ou só com pastas ignoradas."}
        </p>
      </div>
    );
  }

  return (
    <div ref={treeRootRef} className="flex min-h-0 flex-col">
      <div className="mb-1 flex justify-end px-1">
        <button
          type="button"
          onClick={collapseAll}
          className="rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:bg-subtle hover:text-fg"
          title="Recolher tudo"
        >
          Recolher
        </button>
      </div>
      <TreeView
        variant="line"
        activeColor="text-accent"
        selectedId={selectedPath}
        onSelect={handleSelect}
      >
        <TreeList>{treeNodes}</TreeList>
      </TreeView>
    </div>
  );
}
