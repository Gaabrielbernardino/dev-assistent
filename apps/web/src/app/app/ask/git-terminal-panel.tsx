"use client";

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
}: {
  enabled: boolean;
  disabled?: boolean;
  projectLabel?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [commitOpen, setCommitOpen] = useState(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<LogLine[]>([]);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const commitInputRef = useRef<HTMLInputElement | null>(null);
  const panelId = useId();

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
    await runGitCall({ input: line });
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
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition disabled:opacity-45 ${
          open
            ? "border-[#111]/40 bg-white text-[var(--ink)]"
            : "border-[#111]/18 bg-white/80 text-[var(--ink)] hover:border-[#111]/40"
        }`}
      >
        <TerminalIcon />
        <span className="font-[family-name:var(--font-mono)]">git</span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Terminal git"
          className="absolute left-0 top-[calc(100%+0.4rem)] z-40 flex w-[min(36rem,calc(100vw-1.5rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[#1a1b1a] shadow-[0_20px_48px_-28px_rgba(17,17,17,0.7)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/55">
                Terminal git
              </p>
              <p className="truncate font-[family-name:var(--font-mono)] text-[11px] text-[#9be7c4]">
                {projectLabel || "projeto ativo"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLines([])}
              className="rounded-md px-2 py-1 text-[11px] text-white/50 transition hover:bg-white/10 hover:text-white/80"
            >
              Limpar
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-white/10 px-2.5 py-2">
            {QUICK_ACTIONS.map((action) => (
              <span key={action.id} className="contents">
                <button
                  type="button"
                  disabled={running || disabled}
                  onClick={() => void runAction(action.id)}
                  className="rounded-md border border-white/12 bg-white/5 px-2 py-1 font-[family-name:var(--font-mono)] text-[11px] text-[#d7f5e8] transition hover:border-white/25 hover:bg-white/10 disabled:opacity-45"
                >
                  {action.label}
                </button>
                {action.id === COMMIT_BUTTON_AFTER ? (
                  <button
                    type="button"
                    disabled={running || disabled}
                    aria-expanded={commitOpen}
                    onClick={() => setCommitOpen((prev) => !prev)}
                    className={`rounded-md border px-2 py-1 font-[family-name:var(--font-mono)] text-[11px] transition disabled:opacity-45 ${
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
              <span className="shrink-0 font-[family-name:var(--font-mono)] text-[11px] text-white/45">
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
                className="min-w-0 flex-1 rounded-md border border-white/12 bg-black/25 px-2 py-1.5 font-[family-name:var(--font-mono)] text-[12px] text-[#e7e5e0] outline-none placeholder:text-white/25 focus:border-[#9be7c4]/40 disabled:opacity-45"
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
                className="rounded-md bg-[#0b6f66] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#0a5f58] disabled:opacity-45"
              >
                Commit
              </button>
            </form>
          ) : null}

          <div
            ref={logRef}
            className="git-terminal-scroll max-h-64 min-h-[10rem] overflow-y-auto px-3 py-2 font-[family-name:var(--font-mono)] text-[11px] leading-relaxed"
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

          <form
            onSubmit={(event) => void onSubmit(event)}
            className="flex items-center gap-2 border-t border-white/10 px-2.5 py-2"
          >
            <span className="font-[family-name:var(--font-mono)] text-[11px] text-[#9be7c4]">
              $
            </span>
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              disabled={running || disabled}
              spellCheck={false}
              autoComplete="off"
              placeholder="git status"
              className="min-w-0 flex-1 bg-transparent font-[family-name:var(--font-mono)] text-[12px] text-[#e7e5e0] outline-none placeholder:text-white/25 disabled:opacity-45"
            />
            <button
              type="submit"
              disabled={running || disabled || !input.trim()}
              className="rounded-md bg-[#0b6f66] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#0a5f58] disabled:opacity-45"
            >
              {running ? "…" : "Run"}
            </button>
          </form>
        </div>
      ) : null}
    </span>
  );
}
