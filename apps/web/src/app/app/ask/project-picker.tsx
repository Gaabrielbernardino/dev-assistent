"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { createProject, deleteProject, type Project } from "@/lib/api";
import { canPickDirectory, pickDirectory } from "@/lib/pick-directory";
import { LoadingLabel } from "./loading-ui";

export function ProjectPicker({
  projects,
  activeSlug,
  disabled,
  onSelect,
  onOpenInNewTab,
  onCreated,
  onDeleted,
}: {
  projects: Project[];
  activeSlug: string | null | undefined;
  disabled?: boolean;
  onSelect: (slug: string) => void | Promise<void>;
  onOpenInNewTab?: (slug: string) => void | Promise<void>;
  onCreated?: (project: Project) => void | Promise<void>;
  onDeleted?: (project: Project) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [speakableAlias, setSpeakableAlias] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [folderPickerAvailable, setFolderPickerAvailable] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

  const active =
    projects.find((project) => project.slug === activeSlug) ?? null;
  const summary = active?.name ?? "Escolher projeto";

  useEffect(() => {
    setFolderPickerAvailable(canPickDirectory());
  }, [open]);

  useEffect(() => {
    if (!open) {
      setAdding(false);
      setFormError(null);
      return;
    }
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (adding) {
          setAdding(false);
          setFormError(null);
          return;
        }
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, adding]);

  async function pickProject(slug: string) {
    if (disabled || saving || deletingId) return;
    await onSelect(slug);
    setOpen(false);
    setAdding(false);
  }

  async function openProjectInNewTab(slug: string) {
    if (!onOpenInNewTab || disabled || saving || deletingId) return;
    await onOpenInNewTab(slug);
    setOpen(false);
    setAdding(false);
  }

  async function onRemoveProject(project: Project) {
    if (disabled || saving || deletingId) return;
    const ok = window.confirm(
      `Remover o projeto “${project.name}”? O cadastro some da mesa; pedidos antigos permanecem no histórico.`,
    );
    if (!ok) return;
    setDeletingId(project.id);
    setFormError(null);
    try {
      await deleteProject(project.id);
      await onDeleted?.(project);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Falha ao remover projeto",
      );
    } finally {
      setDeletingId(null);
    }
  }

  function startAdd() {
    setAdding(true);
    setFormError(null);
    setName("");
    setSpeakableAlias("");
    setLocalPath("");
  }

  async function onPickFolder() {
    setFormError(null);
    try {
      const picked = await pickDirectory();
      if (!picked) {
        setFormError(
          "Seletor de pasta indisponível neste ambiente. Informe o caminho manualmente.",
        );
        return;
      }
      setLocalPath(picked.path);
      if (!name.trim()) setName(picked.name);
      if (!speakableAlias.trim()) {
        setSpeakableAlias(picked.name.replace(/[-_]+/g, " "));
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Falha ao escolher pasta",
      );
    }
  }

  async function onSubmitAdd(event: FormEvent) {
    event.preventDefault();
    const nextName = name.trim();
    const nextAlias = speakableAlias.trim() || nextName;
    if (!nextName) {
      setFormError("Nome é obrigatório");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const created = await createProject({
        name: nextName,
        speakableAlias: nextAlias,
        localPath: localPath.trim() || undefined,
      });
      await onCreated?.(created);
      await onSelect(created.slug);
      setOpen(false);
      setAdding(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Falha ao cadastrar projeto",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        title={
          active
            ? `${active.name}${active.localPath ? ` — ${active.localPath}` : ""}`
            : "Escolher projeto ativo"
        }
        className={`inline-flex max-w-[14rem] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium text-[var(--ink)] transition disabled:opacity-45 ${
          open
            ? "border-[#111]/40 bg-white"
            : "border-[#111]/18 bg-white/80 hover:border-[#111]/40"
        }`}
      >
        <span
          aria-hidden
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            active ? "bg-[#0b6f66]" : "bg-[#111]/25"
          }`}
        />
        <span className="truncate">{summary}</span>
      </button>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 top-[calc(100%+0.4rem)] z-30 w-[min(22rem,calc(100vw-2rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[#f4f3ef] shadow-[0_20px_48px_-28px_rgba(17,17,17,0.6)]"
        >
          <div className="flex min-w-0 flex-col bg-white/70">
            <div className="px-3.5 pb-1.5 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111]/40">
                Projetos
              </p>
            </div>

            {projects.length > 0 ? (
              <ul
                role="listbox"
                aria-label="Projetos"
                className="max-h-[28rem] space-y-1.5 overflow-y-auto px-2 pb-2 pt-1"
              >
                {projects.map((project) => {
                  const selected = project.slug === activeSlug;
                  const removing = deletingId === project.id;
                  const busy = disabled || saving || Boolean(deletingId);
                  return (
                    <li key={project.id}>
                      <div
                        className={`rounded-xl transition duration-150 ${
                          selected
                            ? "bg-white shadow-[0_10px_28px_-20px_rgba(17,17,17,0.55)] ring-1 ring-[#111]/12"
                            : "bg-white/55 hover:bg-white/90 hover:ring-1 hover:ring-[#111]/08"
                        }`}
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={busy}
                          onClick={() => void pickProject(project.slug)}
                          className="flex w-full items-start gap-3 px-3 pt-3 text-left disabled:opacity-45"
                        >
                          <span
                            aria-hidden
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              selected
                                ? "bg-[#0b6f66]/08"
                                : "bg-[#111]/06"
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                selected ? "bg-[#0b6f66]" : "bg-[#111]/30"
                              }`}
                            />
                          </span>

                          <span className="min-w-0 flex-1 pb-1">
                            <span className="block truncate text-sm font-medium text-[var(--ink)]">
                              {project.name}
                            </span>
                            <span className="mt-1 block truncate text-[12px] leading-snug text-[var(--muted)]">
                              {project.speakableAlias}
                              {project.localPath
                                ? ` · ${project.localPath}`
                                : ""}
                            </span>
                            {selected ? (
                              <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[#111]/40">
                                <span
                                  aria-hidden
                                  className="inline-block h-1 w-1 rounded-full bg-[#0b6f66]"
                                />
                                Em uso
                              </span>
                            ) : null}
                          </span>
                        </button>

                        <div className="flex flex-wrap items-center gap-1 px-3 pb-2.5 pt-1">
                          {onOpenInNewTab ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void openProjectInNewTab(project.slug);
                              }}
                              className="rounded-full bg-[#0b6f66] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#095c55] disabled:opacity-45"
                              title={`Abrir ${project.name}`}
                              aria-label={`Abrir ${project.name}`}
                            >
                              Abrir
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              void onRemoveProject(project);
                            }}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[#9a3b2f] transition hover:bg-[#9a3b2f]/08 disabled:opacity-45"
                            title={`Remover ${project.name}`}
                          >
                            <LoadingLabel
                              loading={removing}
                              loadingText="Removendo…"
                            >
                              Remover
                            </LoadingLabel>
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3.5 pb-2 text-xs text-[var(--muted)]">
                Nenhum projeto cadastrado ainda.
              </p>
            )}

            {formError && !adding ? (
              <p className="px-3.5 pb-2 text-[11px] text-[#9a3b2f]">{formError}</p>
            ) : null}

            <div className="border-t border-[var(--line)] bg-white/40 px-2 py-2">
              {adding ? (
                <form
                  onSubmit={(event) => void onSubmitAdd(event)}
                  className="space-y-2 px-1.5 pb-1 pt-0.5"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111]/40">
                    Novo projeto
                  </p>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-[var(--muted)]">
                      Nome
                    </span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      disabled={saving}
                      autoFocus
                      className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none transition focus:border-[#111]/45"
                      placeholder="meu-app"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-[var(--muted)]">
                      Alias falável
                    </span>
                    <input
                      value={speakableAlias}
                      onChange={(event) =>
                        setSpeakableAlias(event.target.value)
                      }
                      disabled={saving}
                      className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none transition focus:border-[#111]/45"
                      placeholder="meu app"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-[var(--muted)]">
                      Caminho local
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        value={localPath}
                        onChange={(event) => setLocalPath(event.target.value)}
                        disabled={saving}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 font-[family-name:var(--font-mono)] text-[11px] text-[var(--ink)] outline-none transition focus:border-[#111]/45"
                        placeholder="C:\Users\...\projeto"
                      />
                      {folderPickerAvailable ? (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void onPickFolder()}
                          className="shrink-0 rounded-lg border border-[#111]/18 bg-white px-2 py-1.5 text-[11px] font-medium text-[var(--ink)] transition hover:border-[#111]/40 disabled:opacity-45"
                        >
                          Pasta…
                        </button>
                      ) : null}
                    </div>
                  </label>
                  {formError ? (
                    <p className="text-[11px] text-[#9a3b2f]">{formError}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="submit"
                      disabled={saving || !name.trim()}
                      className="rounded-full bg-[var(--ink)] px-3 py-1.5 text-[11px] font-medium text-[#f3f2ee] transition hover:bg-[#2a2a2a] disabled:opacity-45"
                    >
                      <LoadingLabel loading={saving} loadingText="Salvando…">
                        Cadastrar e ativar
                      </LoadingLabel>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setAdding(false);
                        setFormError(null);
                      }}
                      className="rounded-full border border-[#111]/20 px-3 py-1.5 text-[11px] font-medium text-[var(--ink)] transition hover:border-[#111]/45 disabled:opacity-45"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  disabled={disabled || saving}
                  onClick={startAdd}
                  className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition hover:bg-[#0b6f66]/08 disabled:opacity-45"
                >
                  Adicionar projeto…
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </span>
  );
}
