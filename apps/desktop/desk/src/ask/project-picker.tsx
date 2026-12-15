import {
  FormEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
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
  triggerMode = "chip",
}: {
  projects: Project[];
  activeSlug: string | null | undefined;
  disabled?: boolean;
  onSelect: (slug: string) => void | Promise<void>;
  onOpenInNewTab?: (slug: string) => void | Promise<void>;
  onCreated?: (project: Project) => void | Promise<void>;
  onDeleted?: (project: Project) => void | Promise<void>;
  /** chip = seletor clássico; plus = só botão + (abas no header). */
  triggerMode?: "chip" | "plus";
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
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(
    null,
  );
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const active =
    projects.find((project) => project.slug === activeSlug) ?? null;
  const summary = active?.name ?? "Escolher projeto";

  useEffect(() => {
    setFolderPickerAvailable(canPickDirectory());
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !rootRef.current) {
      setMenuPos(null);
      return;
    }
    const update = () => {
      const rect = rootRef.current!.getBoundingClientRect();
      const width = Math.min(352, window.innerWidth - 16);
      let left = rect.left;
      if (left + width > window.innerWidth - 8) {
        left = Math.max(8, window.innerWidth - width - 8);
      }
      setMenuPos({
        top: rect.bottom + 8,
        left,
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setAdding(false);
      setFormError(null);
      return;
    }
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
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
      `Remover o projeto “${project.name}” do cadastro? Isso não apaga arquivos no disco.`,
    );
    if (!ok) return;
    setDeletingId(project.id);
    setFormError(null);
    try {
      await deleteProject(project.id);
      await onDeleted?.(project);
      if (project.slug === activeSlug) {
        setOpen(false);
      }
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

  const menu = open && menuPos
    ? createPortal(
        <div
          ref={menuRef}
          id={listId}
          role="dialog"
          aria-label="Projetos"
          className="fixed z-[80] w-[min(22rem,calc(100vw-2rem))] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden ui-popover"
          style={{ top: menuPos.top, left: menuPos.left }}
        >
          <div className="flex min-w-0 flex-col">
            <div className="px-3.5 pb-1.5 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
                Projetos
              </p>
            </div>

            {projects.length > 0 ? (
              <ul
                role="listbox"
                aria-label="Projetos"
                className="max-h-[min(28rem,70vh)] space-y-1.5 overflow-y-auto px-2 pb-2 pt-1"
              >
                {projects.map((project) => {
                  const selected = project.slug === activeSlug;
                  const removing = deletingId === project.id;
                  const busyRow = disabled || saving || Boolean(deletingId);
                  return (
                    <li key={project.id}>
                      <div
                        className={`ui-menu-item group relative transition duration-150 ${
                          selected ? "ring-1 ring-fg/15" : ""
                        }`}
                        data-selected={selected ? "true" : undefined}
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={busyRow}
                          onClick={() => void pickProject(project.slug)}
                          className="flex w-full items-start gap-3 px-3 pt-3 pr-9 text-left disabled:opacity-45"
                        >
                          <span
                            aria-hidden
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              selected ? "bg-success/8" : "bg-fg/6"
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                selected ? "bg-success" : "bg-fg/30"
                              }`}
                            />
                          </span>

                          <span className="min-w-0 flex-1 pb-1">
                            <span className="block truncate text-sm font-medium text-fg">
                              {project.name}
                            </span>
                            <span className="mt-1 block truncate text-[12px] leading-snug text-fg-muted">
                              {project.speakableAlias}
                              {project.localPath
                                ? ` · ${project.localPath}`
                                : ""}
                            </span>
                            {selected ? (
                              <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-fg/40">
                                <span
                                  aria-hidden
                                  className="inline-block h-1 w-1 rounded-full bg-success"
                                />
                                Em uso
                              </span>
                            ) : null}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={busyRow}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void onRemoveProject(project);
                          }}
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-md text-fg-muted opacity-70 transition hover:bg-danger/10 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-45"
                          title={`Remover ${project.name} do cadastro`}
                          aria-label={`Remover ${project.name} do cadastro`}
                        >
                          <span aria-hidden className="text-base leading-none">
                            {removing ? "…" : "×"}
                          </span>
                        </button>

                        <div className="flex flex-wrap items-center gap-1 px-3 pb-2.5 pt-1">
                          {onOpenInNewTab ? (
                            <button
                              type="button"
                              disabled={busyRow}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void openProjectInNewTab(project.slug);
                              }}
                              className="rounded-full bg-success px-2.5 py-1 text-[11px] font-medium text-on-fg transition hover:bg-success/90 disabled:opacity-45"
                              title={`Abrir ${project.name} em aba`}
                              aria-label={`Abrir ${project.name} em aba`}
                            >
                              Abrir aba
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3.5 pb-2 text-xs text-fg-muted">
                Nenhum projeto cadastrado ainda.
              </p>
            )}

            {formError && !adding ? (
              <p className="px-3.5 pb-2 text-[11px] text-danger">{formError}</p>
            ) : null}

            <div className="border-t border-line px-2 py-2">
              {adding ? (
                <form
                  onSubmit={(event) => void onSubmitAdd(event)}
                  className="space-y-2 px-1.5 pb-1 pt-0.5"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
                    Novo projeto
                  </p>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-fg-muted">
                      Nome
                    </span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      disabled={saving}
                      autoFocus
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-fg outline-none transition focus:border-fg/45"
                      placeholder="meu-app"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-fg-muted">
                      Alias falável
                    </span>
                    <input
                      value={speakableAlias}
                      onChange={(event) =>
                        setSpeakableAlias(event.target.value)
                      }
                      disabled={saving}
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-fg outline-none transition focus:border-fg/45"
                      placeholder="meu app"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-fg-muted">
                      Caminho local
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        value={localPath}
                        onChange={(event) => setLocalPath(event.target.value)}
                        disabled={saving}
                        className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] text-fg outline-none transition focus:border-fg/45"
                        placeholder="C:\Users\...\projeto"
                      />
                      {folderPickerAvailable ? (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void onPickFolder()}
                          className="shrink-0 rounded-lg border border-fg/18 bg-surface px-2 py-1.5 text-[11px] font-medium text-fg transition hover:border-fg/40 disabled:opacity-45"
                        >
                          Pasta…
                        </button>
                      ) : null}
                    </div>
                  </label>
                  {formError ? (
                    <p className="text-[11px] text-danger">{formError}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="submit"
                      disabled={saving || !name.trim()}
                      className="rounded-full bg-fg px-3 py-1.5 text-[11px] font-medium text-on-fg transition hover:bg-fg/85 disabled:opacity-45"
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
                      className="rounded-full border border-fg/20 px-3 py-1.5 text-[11px] font-medium text-fg transition hover:border-fg/45 disabled:opacity-45"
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
                  className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-fg transition hover:bg-success/8 disabled:opacity-45"
                >
                  Adicionar projeto…
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <span ref={rootRef} className="relative inline-flex shrink-0 items-center">
      {triggerMode === "plus" ? (
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          title="Abrir ou adicionar projeto"
          aria-label="Abrir ou adicionar projeto"
          className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-semibold text-fg transition disabled:opacity-45 ${
            open
              ? "border-accent bg-accent-soft text-accent"
              : "border-line-strong bg-subtle hover:border-accent hover:bg-accent-soft hover:text-accent"
          }`}
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M8 3.5v9M3.5 8h9" />
          </svg>
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          title={
            active
              ? `${active.name}${active.localPath ? ` — ${active.localPath}` : ""}`
              : "Escolher projeto ativo"
          }
          className={`inline-flex max-w-[14rem] items-center gap-1.5 ui-chip text-fg transition disabled:opacity-45 ${
            open ? "ui-chip-open" : "ui-chip-idle"
          }`}
        >
          <span
            aria-hidden
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              active ? "bg-success" : "bg-fg/25"
            }`}
          />
          <span className="truncate">{summary}</span>
        </button>
      )}
      {menu}
    </span>
  );
}
