import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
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

function TreeRow({
  node,
  depth,
  expanded,
  selectedPath,
  onToggle,
  onOpenFile,
}: {
  node: FileTreeNode;
  depth: number;
  expanded: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onOpenFile: (path: string) => void;
}) {
  const isDir = node.kind === "dir";
  const open = isDir && expanded.has(node.path);
  const selected = !isDir && selectedPath === node.path;
  const ignored = Boolean(node.ignored);
  const pad = 6 + depth * 12;
  const rowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!selected || !rowRef.current) return;
    // Espera pastas ancestrais expandirem no DOM.
    // Duplo rAF: pastas ancestrais já expandiram no layout.
    let cancelled = false;
    const outer = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled || !rowRef.current) return;
        rowRef.current.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: "smooth",
        });
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outer);
    };
  }, [selected, selectedPath, expanded]);

  return (
    <li>
      <button
        ref={rowRef}
        type="button"
        onClick={() => {
          if (isDir) onToggle(node.path);
          else onOpenFile(node.path);
        }}
        className={`flex w-full items-center gap-1 rounded-md py-1 pr-2 text-left transition hover:bg-[var(--glass-hover)] ${
          selected ? "bg-subtle ring-1 ring-fg/15" : ""
        } ${ignored ? "opacity-55" : ""}`}
        style={{ paddingLeft: pad }}
        title={ignored ? `${node.path} (gitignore)` : node.path}
        data-selected={selected ? "true" : undefined}
        data-ignored={ignored ? "true" : undefined}
      >
        <span className="flex h-4 w-3 shrink-0 items-center justify-center text-fg/40">
          {isDir ? (
            open ? (
              <ChevronDown size={12} strokeWidth={1.75} aria-hidden />
            ) : (
              <ChevronRight size={12} strokeWidth={1.75} aria-hidden />
            )
          ) : (
            <span className="w-3" aria-hidden />
          )}
        </span>
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center ${
            ignored ? "opacity-70" : ""
          }`}
        >
          <ProjectEntryIcon
            path={node.path}
            label={node.label}
            kind={node.kind}
            open={open}
          />
        </span>
        <span
          className={`min-w-0 flex-1 truncate font-mono text-[11px] ${
            ignored
              ? "italic text-fg/45"
              : isDir
                ? "font-medium text-fg/90"
                : "text-fg/80"
          }`}
        >
          {node.label}
        </span>
        {ignored ? (
          <span className="shrink-0 font-mono text-[9px] italic text-fg/35">
            ignore
          </span>
        ) : null}
      </button>
      {isDir && open && node.children && node.children.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {node.children.map((child) => (
            <TreeRow
              key={`${child.kind}:${child.path}`}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selectedPath={selectedPath}
              onToggle={onToggle}
              onOpenFile={onOpenFile}
            />
          ))}
        </ul>
      ) : null}
    </li>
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

  function commitExpanded(next: Set<string>) {
    if (onExpandedChange) onExpandedChange(next);
    else setLocalExpanded(next);
  }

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

  function toggle(path: string) {
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    commitExpanded(next);
  }

  function collapseAll() {
    commitExpanded(new Set());
  }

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
    <div className="flex min-h-0 flex-col">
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
      <ul className="m-0 list-none p-0">
        {roots.map((node) => (
          <TreeRow
            key={`${node.kind}:${node.path}`}
            node={node}
            depth={0}
            expanded={expanded}
            selectedPath={selectedPath}
            onToggle={toggle}
            onOpenFile={onOpenFile}
          />
        ))}
      </ul>
    </div>
  );
}
