"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  listSessionTooling,
  type ProjectMcpInfo,
  type ProjectSkillInfo,
  type ProjectTooling,
} from "@/lib/api";
import { LoadingLabel } from "./loading-ui";

type ToolingTab = "project" | "global";

function ToolsIcon({ className }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5 2.5-2.5z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function McpList({
  items,
  emptyLabel,
}: {
  items: ProjectMcpInfo[];
  emptyLabel: string;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-xl bg-white/70 px-3 py-2 text-[12px] text-[var(--muted)]">
        {emptyLabel}
      </p>
    );
  }
  return (
    <ul className="space-y-1.5">
      {items.map((mcp) => (
        <li
          key={`${mcp.scope}:${mcp.source}:${mcp.id}`}
          className="rounded-xl bg-white/80 px-3 py-2"
        >
          <p className="truncate text-sm font-medium text-[var(--ink)]">
            {mcp.id}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
            {mcp.transport}
            {mcp.detail ? ` · ${mcp.detail}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

function SkillList({
  items,
  emptyLabel,
}: {
  items: ProjectSkillInfo[];
  emptyLabel: string;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-xl bg-white/70 px-3 py-2 text-[12px] text-[var(--muted)]">
        {emptyLabel}
      </p>
    );
  }
  return (
    <ul className="space-y-1.5">
      {items.map((skill) => (
        <li
          key={`${skill.scope}:${skill.path}`}
          className="rounded-xl bg-white/80 px-3 py-2"
          title={skill.path}
        >
          <p className="truncate text-sm font-medium text-[var(--ink)]">
            {skill.name}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--muted)]">
            {skill.description || skill.path}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function ProjectToolingPanel({
  enabled,
  disabled,
  projectLabel,
}: {
  enabled: boolean;
  disabled?: boolean;
  projectLabel?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ToolingTab>("project");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tooling, setTooling] = useState<ProjectTooling | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelId = useId();

  async function refresh() {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      setTooling(await listSessionTooling());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao listar skills/MCPs",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open || !enabled) return;
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on open
  }, [open, enabled, projectLabel]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const projectMcps = useMemo(
    () => (tooling?.mcps ?? []).filter((item) => item.scope === "project"),
    [tooling],
  );
  const globalMcps = useMemo(
    () => (tooling?.mcps ?? []).filter((item) => item.scope === "user"),
    [tooling],
  );
  const projectSkills = useMemo(
    () => (tooling?.skills ?? []).filter((item) => item.scope === "project"),
    [tooling],
  );
  const globalSkills = useMemo(
    () => (tooling?.skills ?? []).filter((item) => item.scope === "user"),
    [tooling],
  );

  const activeMcps = tab === "project" ? projectMcps : globalMcps;
  const activeSkills = tab === "project" ? projectSkills : globalSkills;
  const tabCount =
    tab === "project"
      ? projectMcps.length + projectSkills.length
      : globalMcps.length + globalSkills.length;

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
            ? "Skills e MCPs do projeto e globais"
            : "Ative um projeto com caminho local para ver skills/MCPs"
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
        <ToolsIcon />
        Tools
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Skills e MCPs"
          className="absolute left-0 top-[calc(100%+0.4rem)] z-40 flex w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(32rem,75vh)] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[#f4f3ef] shadow-[0_20px_48px_-28px_rgba(17,17,17,0.6)]"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pb-2 pt-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--ink)]">Tools</p>
              <p className="truncate text-[10px] text-[#111]/45">
                {tab === "project"
                  ? projectLabel || "projeto ativo"
                  : "globais do usuário"}
                {tooling ? ` · ${tabCount} itens` : null}
              </p>
            </div>
            <button
              type="button"
              disabled={loading || disabled}
              onClick={() => void refresh()}
              className="rounded-full px-2.5 py-1 text-[11px] text-[var(--muted)] transition hover:bg-[#111]/06 hover:text-[var(--ink)] disabled:opacity-45"
            >
              <LoadingLabel loading={loading} loadingText="Atualizando…">
                Atualizar
              </LoadingLabel>
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Escopo"
            className="mx-2.5 flex shrink-0 gap-1 rounded-xl bg-[#111]/06 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "project"}
              onClick={() => setTab("project")}
              className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                tab === "project"
                  ? "bg-white text-[var(--ink)] shadow-sm"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              Projeto
              <span className="ml-1 text-[10px] text-[#111]/40">
                {projectMcps.length + projectSkills.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "global"}
              onClick={() => setTab("global")}
              className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                tab === "global"
                  ? "bg-white text-[var(--ink)] shadow-sm"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              Globais
              <span className="ml-1 text-[10px] text-[#111]/40">
                {globalMcps.length + globalSkills.length}
              </span>
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 pb-3 pt-2.5">
            {error ? (
              <p className="rounded-xl bg-[#8a1c14]/08 px-3 py-2 text-[12px] text-[#8a1c14]">
                {error}
              </p>
            ) : null}

            {loading && !tooling ? (
              <p className="px-1 text-[12px] text-[var(--muted)]">Lendo…</p>
            ) : null}

            <section>
              <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/40">
                MCPs · {activeMcps.length}
              </p>
              <McpList
                items={activeMcps}
                emptyLabel={
                  tab === "project"
                    ? "Nenhum MCP em `.cursor/mcp.json` deste projeto."
                    : "Nenhum MCP em `~/.cursor/mcp.json`."
                }
              />
            </section>

            <section>
              <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/40">
                Skills · {activeSkills.length}
              </p>
              <SkillList
                items={activeSkills}
                emptyLabel={
                  tab === "project"
                    ? "Nenhuma skill em `.cursor/skills` / `.agents/skills` deste projeto."
                    : "Nenhuma skill em `~/.cursor/skills` / `~/.agents/skills`."
                }
              />
            </section>
          </div>
        </div>
      ) : null}
    </span>
  );
}
