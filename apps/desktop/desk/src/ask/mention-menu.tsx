import { useEffect, useId, useRef } from "react";

export type MentionOption = (
  | { id: string; kind: "file"; path: string; label: string; detail?: string }
  | { id: string; kind: "dir"; path: string; label: string; detail?: string }
  | { id: string; kind: "web"; label: string; detail?: string }
  | { id: string; kind: "upload"; label: string; detail?: string }
) & { section?: string };

type MentionMenuProps = {
  open: boolean;
  query: string;
  options: MentionOption[];
  loading?: boolean;
  emptyHint?: string;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (option: MentionOption) => void;
  onClose: () => void;
};

export function MentionMenu({
  open,
  query,
  options,
  loading = false,
  emptyHint,
  activeIndex,
  onActiveIndexChange,
  onSelect,
  onClose,
}: MentionMenuProps) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-mention-index="${activeIndex}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  if (!open) return null;

  return (
    <div
      role="listbox"
      id={listId}
      aria-label="Mencionar arquivo ou link"
      className="absolute bottom-[calc(100%-0.25rem)] left-2 right-2 z-30 max-h-56 overflow-hidden rounded-xl border border-line bg-[var(--glass-bg-strong)] shadow-card backdrop-blur-xl sm:left-3 sm:right-auto sm:w-[min(100%,22rem)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <p className="truncate text-[11px] text-fg-muted">
          {query ? (
            <>
              Filtrar: <span className="font-mono text-fg">@{query}</span>
            </>
          ) : (
            "Link, diretórios e arquivos"
          )}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:bg-subtle hover:text-fg"
        >
          Esc
        </button>
      </div>
      {loading ? (
        <p className="px-3 py-3 text-[12px] text-fg-muted">Carregando…</p>
      ) : options.length === 0 ? (
        <p className="px-3 py-3 text-[12px] text-fg-muted">
          {emptyHint ?? "Nenhum arquivo encontrado."}
        </p>
      ) : (
        <ul ref={listRef} className="max-h-44 overflow-y-auto py-1">
          {options.map((option, index) => {
            const active = index === activeIndex;
            return (
              <li key={option.id}>
                {option.section &&
                options[index - 1]?.section !== option.section ? (
                  <p className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
                    {option.section}
                  </p>
                ) : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-mention-index={index}
                  onMouseEnter={() => onActiveIndexChange(index)}
                  onClick={() => onSelect(option)}
                  className={`flex w-full items-start gap-2 px-3 py-1.5 text-left transition ${
                    active
                      ? "bg-accent-soft/50 text-fg"
                      : "text-fg hover:bg-subtle"
                  }`}
                >
                  <span
                    aria-hidden
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-fg/8 text-[10px] font-semibold uppercase text-fg-muted"
                  >
                    {option.kind === "file"
                      ? "F"
                      : option.kind === "dir"
                        ? "D"
                        : option.kind === "web"
                          ? "W"
                          : "+"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium leading-tight">
                      {option.label}
                    </span>
                    {option.detail ? (
                      <span className="block truncate font-mono text-[10px] text-fg-muted">
                        {option.detail}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Detecta `@query` imediatamente antes do cursor. */
export function getMentionAtCaret(
  value: string,
  caret: number,
): { start: number; query: string } | null {
  const before = value.slice(0, Math.max(0, caret));
  const match = before.match(/(^|[\s\n])@([^\s@]*)$/);
  if (!match) return null;
  const query = match[2] ?? "";
  const start = before.length - query.length - 1;
  return { start, query };
}

export function filterProjectFiles(
  files: string[],
  query: string,
  limit = 40,
): string[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  const scored = files
    .map((path) => {
      const lower = path.toLowerCase();
      const base = path.split("/").pop()?.toLowerCase() ?? lower;
      let score = -1;
      if (!q) score = 0;
      else if (base.startsWith(q)) score = 100 - Math.min(base.length, 40);
      else if (lower.includes(`/${q}`)) score = 70;
      else if (lower.includes(q)) score = 40;
      else if (fuzzyIncludes(lower, q)) score = 20;
      return { path, score };
    })
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored.slice(0, limit).map((item) => item.path);
}

function fuzzyIncludes(haystack: string, needle: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i += 1;
    if (i >= needle.length) return true;
  }
  return false;
}

export function looksLikeUrlQuery(query: string): boolean {
  const q = query.trim();
  return /^https?:\/\//i.test(q) || /^[\w.-]+\.[a-z]{2,}(\/|\?|#|$)/i.test(q);
}
