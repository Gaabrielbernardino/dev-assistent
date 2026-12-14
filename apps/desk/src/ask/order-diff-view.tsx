import { useEffect, useMemo, useRef, useState } from "react";
import { getOrderChangeDiff, type FileDiff } from "@/lib/api";

type DiffLineKind = "add" | "del" | "ctx";

type DiffLineItem = {
  line: string;
  number: number | null;
  kind: DiffLineKind;
};

type OverviewMark = {
  kind: "add" | "del";
  top: number;
  height: number;
};

function classifyDiffLine(line: string): DiffLineKind {
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  return "ctx";
}

function DiffLine({
  line,
  number,
}: {
  line: string;
  number: number | null;
}) {
  const kind = classifyDiffLine(line);
  const className =
    kind === "add"
      ? "bg-success/14 text-success"
      : kind === "del"
        ? "bg-danger/14 text-danger"
        : "text-fg/80";

  const marker = kind === "add" ? "+" : kind === "del" ? "-" : " ";
  const text =
    line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")
      ? line.slice(1)
      : line;

  return (
    <div
      className={`grid grid-cols-[3rem_1.25rem_minmax(0,1fr)] whitespace-pre-wrap break-all ${className}`}
    >
      <span className="select-none border-r border-line/60 px-2 py-0.5 text-right font-mono text-[10px] tabular-nums text-fg/35">
        {number ?? ""}
      </span>
      <span className="select-none px-1 py-0.5 text-center font-mono text-[12px] opacity-80">
        {marker}
      </span>
      <span className="px-2 py-0.5">{text || " "}</span>
    </div>
  );
}

/** Linhas do arquivo completo a partir do patch unificado (-U alto). */
function fullFileLines(patch: string): DiffLineItem[] {
  const raw = patch.replace(/\r\n/g, "\n").split("\n");
  const out: DiffLineItem[] = [];
  let newLine = 0;
  let oldLine = 0;
  let inHunk = false;

  for (const line of raw) {
    if (
      line.startsWith("diff ") ||
      line.startsWith("index ") ||
      line.startsWith("---") ||
      line.startsWith("+++")
    ) {
      continue;
    }
    if (line.startsWith("@@")) {
      inHunk = true;
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        oldLine = Number(match[1]) - 1;
        newLine = Number(match[2]) - 1;
      }
      continue;
    }
    if (!inHunk && !line) continue;

    if (line.startsWith("+")) {
      newLine += 1;
      out.push({ line, number: newLine, kind: "add" });
      continue;
    }
    if (line.startsWith("-")) {
      oldLine += 1;
      out.push({ line, number: null, kind: "del" });
      continue;
    }
    if (line.startsWith(" ") || line === "") {
      oldLine += 1;
      newLine += 1;
      out.push({
        line: line.startsWith(" ") ? line : ` ${line}`,
        number: newLine,
        kind: "ctx",
      });
    }
  }
  return out;
}

/** Agrupa linhas add/del consecutivas em marcas da overview (0–100%). */
function buildOverviewMarks(lines: DiffLineItem[]): OverviewMark[] {
  const total = Math.max(lines.length, 1);
  const marks: OverviewMark[] = [];
  let i = 0;
  while (i < lines.length) {
    const kind = lines[i]!.kind;
    if (kind === "ctx") {
      i += 1;
      continue;
    }
    const start = i;
    while (i < lines.length && lines[i]!.kind === kind) i += 1;
    const top = (start / total) * 100;
    const height = Math.max(((i - start) / total) * 100, 0.35);
    marks.push({ kind, top, height });
  }
  return marks;
}

function DiffOverviewRuler({
  marks,
  viewport,
  onJump,
}: {
  marks: OverviewMark[];
  viewport: { top: number; height: number } | null;
  onJump: (ratio: number) => void;
}) {
  return (
    <div
      role="presentation"
      aria-hidden
      className="absolute inset-y-0 right-0 z-[2] w-2.5 cursor-pointer border-l border-line/50 bg-subtle/40"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientY - rect.top) / Math.max(rect.height, 1);
        onJump(Math.min(1, Math.max(0, ratio)));
      }}
    >
      {marks.map((mark, index) => (
        <span
          key={`${mark.kind}-${index}-${mark.top}`}
          className={`pointer-events-none absolute right-0 w-full rounded-[1px] ${
            mark.kind === "add" ? "bg-success" : "bg-accent"
          }`}
          style={{
            top: `${mark.top}%`,
            height: `${mark.height}%`,
            minHeight: 2,
            opacity: 0.9,
          }}
        />
      ))}
      {viewport ? (
        <span
          className="pointer-events-none absolute right-0 w-full border border-fg/25 bg-fg/10"
          style={{
            top: `${viewport.top}%`,
            height: `${Math.max(viewport.height, 2)}%`,
          }}
        />
      ) : null}
    </div>
  );
}

export function OrderDiffView({
  orderId,
  path,
  onClose,
  onEdit,
  refreshKey = 0,
}: {
  orderId: string;
  path: string;
  onClose: () => void;
  /** Abre o editor de texto no worktree (mesma path). */
  onEdit?: () => void;
  /** Incrementa após save na mesa para refetch do patch. */
  refreshKey?: number;
}) {
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<{
    top: number;
    height: number;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDiff(null);
    void getOrderChangeDiff(orderId, path)
      .then((next) => {
        if (cancelled) return;
        setDiff(next);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Falha ao carregar arquivo",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, path, refreshKey]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const lines =
    diff && !diff.binary && diff.patch ? fullFileLines(diff.patch) : [];
  const marks = useMemo(() => buildOverviewMarks(lines), [lines]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    function updateViewport() {
      const node = scrollRef.current;
      if (!node) return;
      const max = Math.max(node.scrollHeight - node.clientHeight, 0);
      if (node.scrollHeight <= 0) {
        setViewport(null);
        return;
      }
      const top = (node.scrollTop / node.scrollHeight) * 100;
      const height = (node.clientHeight / node.scrollHeight) * 100;
      setViewport({
        top,
        height: max === 0 ? 100 : Math.max(height, 2),
      });
    }

    updateViewport();
    el.addEventListener("scroll", updateViewport, { passive: true });
    const observer = new ResizeObserver(updateViewport);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateViewport);
      observer.disconnect();
    };
  }, [lines.length, loading]);

  function jumpToRatio(ratio: number) {
    const el = scrollRef.current;
    if (!el) return;
    const max = Math.max(el.scrollHeight - el.clientHeight, 0);
    el.scrollTop = max * ratio;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/70 bg-surface/70 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="min-w-0">
          <p className="ui-eyebrow">Arquivo completo</p>
          <p
            className="mt-0.5 truncate font-mono text-sm font-medium text-fg"
            title={path}
          >
            {path}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onEdit ? (
            <button
              type="button"
              onClick={onEdit}
              className="ui-btn ui-btn-primary ui-btn-sm shrink-0"
            >
              Editar
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="ui-btn ui-btn-sm shrink-0 border border-line bg-subtle text-fg hover:bg-[var(--glass-hover)]"
          >
            Fechar
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          className="history-scroll absolute inset-0 overflow-auto pr-3"
        >
          {loading ? (
            <p className="px-6 py-10 text-sm text-fg-muted">
              Carregando arquivo…
            </p>
          ) : null}
          {error ? (
            <p className="mx-4 my-4 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-6">
              {error}
            </p>
          ) : null}
          {diff?.binary ? (
            <p className="px-6 py-10 text-sm text-fg-muted">Arquivo binário.</p>
          ) : null}
          {diff && !diff.binary ? (
            <div className="font-mono text-[12px] leading-5">
              {lines.length === 0 ? (
                <p className="px-6 py-10 text-sm text-fg-muted">Sem conteúdo.</p>
              ) : (
                lines.map((item, index) => (
                  <DiffLine
                    key={`${index}-${item.number ?? "d"}-${item.line.slice(0, 24)}`}
                    line={item.line}
                    number={item.number}
                  />
                ))
              )}
              {diff.truncated ? (
                <p className="border-t border-line px-3 py-2 text-[11px] text-fg-muted">
                  … truncado
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        {lines.length > 0 ? (
          <DiffOverviewRuler
            marks={marks}
            viewport={viewport}
            onJump={jumpToRatio}
          />
        ) : null}
      </div>
    </div>
  );
}
