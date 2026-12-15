import { FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  runSessionGit,
  type GitActionId,
  type GitRunResult,
} from "@/lib/api";

type LogLine = {
  id: string;
  kind: "cmd" | "out" | "warn" | "err" | "meta";
  text: string;
};

type WorktreeTone = "staged" | "modified" | "untracked" | "conflict";

type WorktreeFile = {
  path: string;
  xy: string;
  mark: string;
  tone: WorktreeTone;
};

function classifyStderrKind(
  text: string,
  ok: boolean,
): "warn" | "err" {
  const lower = text.toLowerCase();
  if (/\bwarning\b|warn:/.test(lower)) return "warn";
  if (/\bfatal\b|\berror\b/.test(lower)) return "err";
  // git costuma mandar info/progress em stderr mesmo com sucesso
  if (ok) return "warn";
  return "err";
}

function statusTone(xy: string): WorktreeTone {
  if (/U|AA|DD/.test(xy)) return "conflict";
  if (xy === "??" || xy === "!!") return "untracked";
  if (xy[0] !== " " && xy[0] !== "?") return "staged";
  return "modified";
}

function statusMark(xy: string): string {
  if (xy === "??") return "?";
  if (/U/.test(xy)) return "U";
  const staged = xy[0] !== " " && xy[0] !== "?" ? xy[0] : "";
  const work = xy[1] !== " " && xy[1] !== "?" ? xy[1] : "";
  return staged || work || xy.trim() || "·";
}

function parseStatusPorcelain(stdout: string): {
  branch: string | null;
  files: WorktreeFile[];
} {
  let branch: string | null = null;
  const files: WorktreeFile[] = [];

  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (line.startsWith("## ")) {
      const head = line.slice(3);
      branch = head.split("...")[0]?.split(" ")[0]?.trim() || null;
      continue;
    }
    if (line.length < 4) continue;
    const xy = line.slice(0, 2);
    let path = line.slice(3).trim();
    if (path.includes(" -> ")) {
      path = path.split(" -> ").pop()?.trim() || path;
    }
    if (path.startsWith('"') && path.endsWith('"')) {
      path = path.slice(1, -1).replace(/\\(["\\])/g, "$1");
    }
    files.push({
      path,
      xy,
      mark: statusMark(xy),
      tone: statusTone(xy),
    });
  }

  return { branch, files };
}

const TONE_CLASS: Record<WorktreeTone, string> = {
  staged: "text-[#9be7c4]",
  modified: "text-[#fbbf24]",
  untracked: "text-[#7dd3fc]",
  conflict: "text-[#fca5a5]",
};

const QUICK_ACTIONS: Array<{ id: GitActionId; label: string }> = [
  { id: "status", label: "status" },
  { id: "diff", label: "diff" },
  { id: "log", label: "log" },
  { id: "fetch", label: "fetch" },
  { id: "pull", label: "pull" },
  { id: "add", label: "add" },
  { id: "push", label: "push" },
  { id: "stash-list", label: "stash ls" },
  { id: "stash-push", label: "stash" },
  { id: "stash-pop", label: "pop" },
];

const COMMIT_BUTTON_AFTER = "add";

function TerminalIcon({ className }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={className}
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M7 10l3 2-3 2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 14h5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GitTerminalPanel({
  enabled,
  disabled,
  projectLabel,
  onOpenConflict,
}: {
  enabled: boolean;
  disabled?: boolean;
  projectLabel?: string | null;
  /** Abre o painel de resolução (mesmo slot dos diffs). */
  onOpenConflict?: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [commitOpen, setCommitOpen] = useState(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [worktreeBranch, setWorktreeBranch] = useState<string | null>(null);
  const [worktreeFiles, setWorktreeFiles] = useState<WorktreeFile[]>([]);
  const [worktreeLoading, setWorktreeLoading] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const commitInputRef = useRef<HTMLInputElement | null>(null);
  const panelId = useId();

  async function refreshWorktree() {
    if (!enabled) return;
    setWorktreeLoading(true);
    try {
      const result = await runSessionGit({
        argv: ["status", "--porcelain=v1", "-b"],
      });
      if (!result.ok && !result.stdout) {
        setWorktreeFiles([]);
        return;
      }
      const parsed = parseStatusPorcelain(result.stdout);
      setWorktreeBranch(parsed.branch);
      setWorktreeFiles(parsed.files);
    } catch {
      // mantém snapshot anterior
    } finally {
      setWorktreeLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setCommitOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (commitOpen) {
        setCommitOpen(false);
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, commitOpen]);

  useEffect(() => {
    if (!open) {
      setCommitOpen(false);
      return;
    }
    if (commitOpen) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open, commitOpen]);

  useEffect(() => {
    if (!commitOpen) return;
    const timer = window.setTimeout(() => commitInputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [commitOpen]);

  useEffect(() => {
    if (!open || !enabled) return;
    void refreshWorktree();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on open
  }, [open, enabled, projectLabel]);

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines]);

  function appendResult(result: GitRunResult) {
    const batch: LogLine[] = [
      {
        id: `${Date.now()}-cmd`,
        kind: "cmd",
        text: `$ ${result.command}`,
      },
    ];
    if (result.stdout) {
      batch.push({
        id: `${Date.now()}-out`,
        kind: "out",
        text: result.stdout,
      });
    }
    if (result.stderr) {
      batch.push({
        id: `${Date.now()}-stderr`,
        kind: classifyStderrKind(result.stderr, result.ok),
        text: result.stderr,
      });
    }
    if (!result.stdout && !result.stderr) {
      batch.push({
        id: `${Date.now()}-meta`,
        kind: "meta",
        text: result.ok ? "(sem saída)" : `falhou (code ${result.code})`,
      });
    } else if (!result.ok) {
      batch.push({
        id: `${Date.now()}-code`,
        kind: "meta",
        text: `exit ${result.code}`,
      });
    }
    setLines((prev) => [...prev.slice(-80), ...batch]);
  }

  async function runGitCall(body: {
    action?: GitActionId;
    input?: string;
    argv?: string[];
  }) {
    if (!enabled || disabled || running) return;
    setRunning(true);
    try {
      appendResult(await runSessionGit(body));
      await refreshWorktree();
    } catch (err) {
      setLines((prev) => [
        ...prev,
        {
          id: `${Date.now()}-err`,
          kind: "err",
          text: err instanceof Error ? err.message : "Falha ao executar git",
        },
      ]);
    } finally {
      setRunning(false);
    }
  }

  async function runAction(action: GitActionId) {
    setCommitOpen(false);
    await runGitCall({ action });
  }

  async function onCommitSubmit(event: FormEvent) {
    event.preventDefault();
    const message = commitMessage.trim();
    if (!message || !enabled || disabled || running) return;
    setCommitMessage("");
    setCommitOpen(false);
    await runGitCall({ argv: ["commit", "-m", message] });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const line = input.trim();
    if (!line || !enabled || disabled || running) return;
    setInput("");
    setCommitOpen(false);
    inputRef.current?.focus();
    await runGitCall({ input: line });
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled || !enabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        title={
          enabled
            ? "Terminal git do projeto ativo"
            : "Ative um projeto com caminho local para usar o terminal git"
        }
        onClick={() => {
          if (!enabled) return;
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center gap-1.5 ui-chip transition disabled:opacity-45 ${
          open
            ? "ui-chip-open"
            : "ui-chip-idle"
        }`}
      >
        <TerminalIcon />
        <span className="font-mono">git</span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Terminal git"
          className="absolute left-0 top-[calc(100%+0.5rem)] z-[60] flex w-[min(44rem,calc(100vw-1.5rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#141516] shadow-pop"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/55">
                Terminal git
              </p>
              <p className="truncate font-mono text-[11px] text-[#9be7c4]">
                {projectLabel || "projeto ativo"}
                {worktreeBranch ? (
                  <span className="text-white/35"> · {worktreeBranch}</span>
                ) : null}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={worktreeLoading || running}
                onClick={() => void refreshWorktree()}
                className="rounded-md px-2 py-1 text-[11px] text-white/50 transition hover:bg-white/10 hover:text-white/80 disabled:opacity-45"
              >
                {worktreeLoading ? "…" : "Refresh"}
              </button>
              <button
                type="button"
                onClick={() => setLines([])}
                className="rounded-md px-2 py-1 text-[11px] text-white/50 transition hover:bg-white/10 hover:text-white/80"
              >
                Limpar
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-white/10 px-2.5 py-2">
            {QUICK_ACTIONS.map((action) => (
              <span key={action.id} className="contents">
                <button
                  type="button"
                  disabled={running || disabled}
                  onClick={() => void runAction(action.id)}
                  className="rounded-md border border-white/12 bg-white/5 px-2 py-1 font-mono text-[11px] text-[#d7f5e8] transition hover:border-white/25 hover:bg-white/10 disabled:opacity-45"
                >
                  {action.label}
                </button>
                {action.id === COMMIT_BUTTON_AFTER ? (
                  <button
                    type="button"
                    disabled={running || disabled}
                    aria-expanded={commitOpen}
                    onClick={() => setCommitOpen((prev) => !prev)}
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] transition disabled:opacity-45 ${
                      commitOpen
                        ? "border-[#9be7c4]/45 bg-[#9be7c4]/15 text-[#9be7c4]"
                        : "border-white/12 bg-white/5 text-[#d7f5e8] hover:border-white/25 hover:bg-white/10"
                    }`}
                  >
                    commit
                  </button>
                ) : null}
              </span>
            ))}
          </div>

          {commitOpen ? (
            <form
              onSubmit={(event) => void onCommitSubmit(event)}
              className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-2.5 py-2"
            >
              <span className="shrink-0 font-mono text-[11px] text-white/45">
                -m
              </span>
              <input
                ref={commitInputRef}
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                disabled={running || disabled}
                spellCheck={false}
                autoComplete="off"
                placeholder="mensagem do commit"
                className="min-w-0 flex-1 rounded-md border border-white/12 bg-black/25 px-2 py-1.5 font-mono text-[12px] text-[#e7e5e0] outline-none placeholder:text-white/25 focus:border-[#9be7c4]/40 disabled:opacity-45"
              />
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  setCommitOpen(false);
                  setCommitMessage("");
                }}
                className="rounded-md px-2 py-1 text-[11px] text-white/45 transition hover:bg-white/10 hover:text-white/80 disabled:opacity-45"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={running || disabled || !commitMessage.trim()}
                className="rounded-md bg-success px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-success/90 disabled:opacity-45"
              >
                Commit
              </button>
            </form>
          ) : null}

          <div className="grid min-h-[10rem] max-h-64 grid-cols-[13.5rem_minmax(0,1fr)] overflow-hidden border-b border-white/10">
            <aside className="flex min-h-0 max-h-64 flex-col border-r border-white/10 bg-black/20 px-2.5 py-2">
              <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/40">
                  Worktree
                </p>
                <span className="font-mono text-[10px] text-white/30">
                  {worktreeFiles.length}
                </span>
              </div>
              {worktreeFiles.length === 0 ? (
                <p className="text-[11px] text-white/30">
                  {worktreeLoading ? "lendo…" : "limpo"}
                </p>
              ) : (
                <ul className="git-terminal-scroll min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                  {worktreeFiles.map((file) => {
                    const clickable =
                      file.tone === "conflict" && Boolean(onOpenConflict);
                    const row = (
                      <>
                        <span
                          className={`w-3 shrink-0 font-semibold ${TONE_CLASS[file.tone]}`}
                        >
                          {file.mark}
                        </span>
                        <span className="min-w-0 truncate text-[#e7e5e0]/85">
                          {file.path}
                        </span>
                      </>
                    );
                    return (
                      <li
                        key={`${file.xy}:${file.path}`}
                        className="min-w-0"
                        title={
                          clickable
                            ? `Resolver conflito: ${file.path}`
                            : `${file.xy} ${file.path}`
                        }
                      >
                        {clickable ? (
                          <button
                            type="button"
                            onClick={() => onOpenConflict?.(file.path)}
                            className="flex w-full min-w-0 items-start gap-1.5 rounded px-0.5 py-0.5 text-left font-mono text-[11px] leading-snug transition hover:bg-white/10"
                          >
                            {row}
                          </button>
                        ) : (
                          <div className="flex min-w-0 items-start gap-1.5 font-mono text-[11px] leading-snug">
                            {row}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-auto shrink-0 pt-2 text-[9px] leading-tight text-white/25">
                M staged · amarelo unstaged · ? untracked
              </p>
            </aside>

            <div
              ref={logRef}
              className="git-terminal-scroll min-h-0 max-h-64 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed"
            >
              {lines.length === 0 ? (
                <p className="text-white/35">
                  Ações rápidas ou digite um comando git (ex.: status, add -A,
                  commit -m &quot;msg&quot;, push).
                </p>
              ) : (
                lines.map((line) => (
                  <pre
                    key={line.id}
                    className={`mb-2 whitespace-pre-wrap break-words last:mb-0 ${
                      line.kind === "cmd"
                        ? "text-[#7dd3fc]"
                        : line.kind === "warn"
                          ? "text-[#fbbf24]"
                          : line.kind === "err"
                            ? "text-[#fca5a5]"
                            : line.kind === "meta"
                              ? "text-white/40"
                              : "text-[#e7e5e0]"
                    }`}
                  >
                    {line.text}
                  </pre>
                ))
              )}
            </div>
          </div>

          <form
            onSubmit={(event) => void onSubmit(event)}
            className="flex items-center gap-2 border-t border-white/10 px-2.5 py-2"
          >
            <span className="font-mono text-[11px] text-[#9be7c4]">
              $
            </span>
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              readOnly={running}
              disabled={disabled}
              spellCheck={false}
              autoComplete="off"
              placeholder="git status"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-[#e7e5e0] outline-none placeholder:text-white/25 read-only:opacity-60 disabled:opacity-45"
            />
            <button
              type="submit"
              disabled={running || disabled || !input.trim()}
              className="rounded-md bg-success px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-success/90 disabled:opacity-45"
            >
              {running ? "…" : "Run"}
            </button>
          </form>
        </div>
      ) : null}
    </span>
  );
}
