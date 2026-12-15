import { FormEvent, useEffect, useState } from "react";
import {
  cloneProject,
  createBlankProject,
  createProject,
  deleteProject,
  type Project,
} from "@/lib/api";
import { canPickDirectory, pickDirectory } from "@/lib/pick-directory";
import { AnimatedMascot, type MascotMood } from "./animated-mascot";
import { LoadingLabel } from "./loading-ui";

type BootstrapMode = "blank" | "clone" | null;

export function WorkspaceEmptyState({
  hasActiveProject,
  forceOpenProjects = false,
  projects = [],
  mascotMood,
  disabled,
  onReady,
  onSelectExisting,
  onDeleted,
}: {
  hasActiveProject: boolean;
  /** Força a tela de abrir/clonar/criar (ex.: botão +), mesmo com projeto ativo. */
  forceOpenProjects?: boolean;
  projects?: Project[];
  mascotMood: MascotMood;
  disabled?: boolean;
  onReady: (project: Project) => void | Promise<void>;
  onSelectExisting?: (slug: string) => void | Promise<void>;
  /** Após remover do cadastro (não apaga arquivos no disco). */
  onDeleted?: (project: Project) => void | Promise<void>;
}) {
  const showOpenProjects = forceOpenProjects || !hasActiveProject;
  const [mode, setMode] = useState<BootstrapMode>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folderPickerAvailable, setFolderPickerAvailable] = useState(false);

  const [name, setName] = useState("");
  const [speakableAlias, setSpeakableAlias] = useState("");
  const [parentPath, setParentPath] = useState("");
  const [repoUrl, setRepoUrl] = useState("");

  useEffect(() => {
    setFolderPickerAvailable(canPickDirectory());
  }, []);

  function resetForm() {
    setName("");
    setSpeakableAlias("");
    setParentPath("");
    setRepoUrl("");
    setError(null);
  }

  function openMode(next: BootstrapMode) {
    if (disabled || busyAction) return;
    resetForm();
    setMode(next);
  }

  async function onPickParent() {
    setError(null);
    try {
      const picked = await pickDirectory();
      if (!picked) {
        setError(
          "Seletor de pasta indisponível. Informe o caminho da pasta pai manualmente.",
        );
        return;
      }
      setParentPath(picked.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao escolher pasta");
    }
  }

  async function onOpenDesktopProject() {
    if (disabled || busyAction) return;
    setError(null);
    setBusyAction("open");
    try {
      if (!canPickDirectory()) {
        setError(
          "Abrir pasta no desktop só está disponível no app Electron.",
        );
        return;
      }
      const picked = await pickDirectory();
      if (!picked) return;
      const created = await createProject({
        name: picked.name,
        speakableAlias: picked.name.replace(/[-_]+/g, " "),
        localPath: picked.path,
      });
      await onReady(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao abrir projeto",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function onSubmitBootstrap(event: FormEvent) {
    event.preventDefault();
    if (!mode || disabled || busyAction) return;

    const nextName = name.trim();
    const nextParent = parentPath.trim();
    const nextAlias = speakableAlias.trim() || undefined;
    const nextRepo = repoUrl.trim();

    if (!nextParent) {
      setError("Escolha a pasta onde o projeto vai ficar");
      return;
    }
    if (mode === "blank" && !nextName) {
      setError("Nome é obrigatório");
      return;
    }
    if (mode === "clone" && !nextRepo) {
      setError("URL do repositório é obrigatória");
      return;
    }

    setBusyAction(mode);
    setError(null);
    try {
      const created =
        mode === "blank"
          ? await createBlankProject({
              name: nextName,
              speakableAlias: nextAlias,
              parentPath: nextParent,
            })
          : await cloneProject({
              repoUrl: nextRepo,
              parentPath: nextParent,
              name: nextName || undefined,
              speakableAlias: nextAlias,
            });
      setMode(null);
      resetForm();
      await onReady(created);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : mode === "blank"
            ? "Falha ao criar projeto"
            : "Falha ao clonar repositório",
      );
    } finally {
      setBusyAction(null);
    }
  }

  if (!showOpenProjects) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <span className="relative h-20 w-20">
          <AnimatedMascot mood={mascotMood} className="h-full w-full" />
        </span>
        <div className="space-y-1.5">
          <p className="text-lg font-semibold tracking-tight">
            Nenhuma solicitação em foco
          </p>
          <p className="max-w-sm text-sm leading-relaxed text-fg-muted">
            Crie uma solicitação no painel ao lado ou escolha uma do histórico. Aqui
            você acompanha confirmação, execução e resultado.
          </p>
        </div>
        <ul className="mt-2 grid w-full max-w-xl gap-2 text-left sm:grid-cols-3">
          {[
            ["1", "Peça", "Por texto ou anexo."],
            ["2", "Confirme", "Ações de alto impacto pedem seu sim."],
            ["3", "Acompanhe", "Progresso e resultado ao vivo."],
          ].map(([n, title, body]) => (
            <li key={n} className="ui-card px-3.5 py-3">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-subtle font-mono text-[11px] font-semibold text-fg-muted">
                {n}
              </span>
              <p className="mt-2 text-sm font-medium">{title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                {body}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const actions = [
    {
      id: "open",
      title: "Abrir projeto no desktop",
      body: "Escolha uma pasta local já existente.",
      loadingText: "Abrindo…",
      onClick: () => void onOpenDesktopProject(),
    },
    {
      id: "clone",
      title: "Clonar um repositório",
      body: "Git clone para uma pasta e cadastra na mesa.",
      loadingText: "Preparando…",
      onClick: () => openMode("clone"),
    },
    {
      id: "blank",
      title: "Criar um projeto em branco",
      body: "Nova pasta vazia pronta para solicitações.",
      loadingText: "Preparando…",
      onClick: () => openMode("blank"),
    },
  ] as const;

  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="relative h-20 w-20">
        <AnimatedMascot mood={mascotMood} className="h-full w-full" />
      </span>
      <div className="space-y-1.5">
        <p className="text-lg font-semibold tracking-tight">
          {forceOpenProjects && hasActiveProject
            ? "Abrir projeto"
            : "Nenhuma mesa aberta"}
        </p>
        <p className="max-w-sm text-sm leading-relaxed text-fg-muted">
          Abra uma pasta, clone um repositório ou crie um projeto em branco
          para começar a pedir.
        </p>
      </div>
      {projects.length > 0 && onSelectExisting ? (
        <div className="w-full max-w-xl text-left">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
            Já cadastrados
          </p>
          <ul className="max-h-36 space-y-1 overflow-y-auto">
            {projects.map((project) => {
              const removing = deletingId === project.id;
              const rowBusy =
                disabled || Boolean(busyAction) || Boolean(deletingId);
              return (
                <li key={project.id}>
                  <div className="ui-card group flex w-full items-center gap-1 px-1 py-1 transition hover:border-fg/30 hover:bg-[var(--glass-hover)]">
                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() => void onSelectExisting(project.slug)}
                      className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left disabled:opacity-45"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {project.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-fg-muted">
                          {project.localPath || project.speakableAlias}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-medium text-fg-muted">
                        {removing ? "…" : "Abrir"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={rowBusy}
                      title={`Remover “${project.name}” do cadastro`}
                      aria-label={`Remover ${project.name} do cadastro`}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void (async () => {
                          const ok = window.confirm(
                            `Remover o projeto “${project.name}” do cadastro? Isso não apaga arquivos no disco.`,
                          );
                          if (!ok) return;
                          setDeletingId(project.id);
                          setError(null);
                          try {
                            await deleteProject(project.id);
                            await onDeleted?.(project);
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Falha ao remover projeto",
                            );
                          } finally {
                            setDeletingId(null);
                          }
                        })();
                      }}
                      className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-muted opacity-70 transition hover:bg-danger/10 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-45"
                    >
                      <span aria-hidden className="text-base leading-none">
                        ×
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <ul className="mt-2 grid w-full max-w-xl gap-2 text-left sm:grid-cols-3">
        {actions.map((action, index) => {
          const loading = busyAction === action.id;
          return (
            <li key={action.id}>
              <button
                type="button"
                disabled={disabled || Boolean(busyAction)}
                onClick={action.onClick}
                className="ui-card flex h-full w-full flex-col px-3.5 py-3 text-left transition hover:border-fg/30 hover:bg-[var(--glass-hover)] disabled:opacity-45"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-subtle font-mono text-[11px] font-semibold text-fg-muted">
                  {index + 1}
                </span>
                <p className="mt-2 text-sm font-medium">
                  <LoadingLabel loading={loading} loadingText={action.loadingText}>
                    {action.title}
                  </LoadingLabel>
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                  {action.body}
                </p>
              </button>
            </li>
          );
        })}
      </ul>
      {error && !mode ? (
        <p className="max-w-md text-sm text-danger">{error}</p>
      ) : null}

      {mode ? (
        <div
          className="ui-overlay fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busyAction) {
              setMode(null);
              resetForm();
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label={
              mode === "blank" ? "Criar projeto em branco" : "Clonar repositório"
            }
            onSubmit={(event) => void onSubmitBootstrap(event)}
            className="ui-dialog w-full max-w-md overflow-hidden"
          >
            <div className="space-y-3 px-5 py-4 text-left">
              <div>
                <p className="text-sm font-semibold">
                  {mode === "blank"
                    ? "Criar projeto em branco"
                    : "Clonar repositório"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  {mode === "blank"
                    ? "Cria uma pasta nova e ativa a mesa nela."
                    : "Clona o remoto na pasta escolhida e ativa a mesa."}
                </p>
              </div>

              {mode === "clone" ? (
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-fg-muted">
                    URL do repositório
                  </span>
                  <input
                    value={repoUrl}
                    onChange={(event) => setRepoUrl(event.target.value)}
                    disabled={Boolean(busyAction)}
                    required
                    autoFocus
                    className="ui-field font-mono text-xs"
                    placeholder="https://github.com/org/repo.git"
                  />
                </label>
              ) : null}

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-fg-muted">
                  {mode === "blank" ? "Nome" : "Nome da pasta (opcional)"}
                </span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={Boolean(busyAction)}
                  required={mode === "blank"}
                  autoFocus={mode === "blank"}
                  className="ui-field"
                  placeholder={mode === "blank" ? "meu-app" : "repo"}
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-fg-muted">
                  Alias falável (opcional)
                </span>
                <input
                  value={speakableAlias}
                  onChange={(event) => setSpeakableAlias(event.target.value)}
                  disabled={Boolean(busyAction)}
                  className="ui-field"
                  placeholder="meu app"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-fg-muted">
                  Pasta pai
                </span>
                <div className="flex gap-1.5">
                  <input
                    value={parentPath}
                    onChange={(event) => setParentPath(event.target.value)}
                    disabled={Boolean(busyAction)}
                    required
                    className="ui-field min-w-0 flex-1 font-mono text-xs"
                    placeholder="C:\Users\...\Desktop"
                  />
                  {folderPickerAvailable ? (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void onPickParent()}
                      className="shrink-0 rounded-lg border border-fg/18 bg-surface px-2.5 text-xs font-medium text-fg transition hover:border-fg/40 disabled:opacity-45"
                    >
                      Pasta…
                    </button>
                  ) : null}
                </div>
              </label>

              {error ? <p className="text-xs text-danger">{error}</p> : null}
            </div>
            <div className="ui-dialog-footer">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  setMode(null);
                  resetForm();
                }}
                className="rounded-full border border-fg/20 px-3 py-1.5 text-[11px] font-medium text-fg transition hover:border-fg/45 disabled:opacity-45"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className="rounded-full bg-fg px-3 py-1.5 text-[11px] font-medium text-on-fg transition hover:bg-fg/85 disabled:opacity-45"
              >
                <LoadingLabel
                  loading={Boolean(busyAction)}
                  loadingText={mode === "clone" ? "Clonando…" : "Criando…"}
                >
                  {mode === "clone" ? "Clonar e abrir" : "Criar e abrir"}
                </LoadingLabel>
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
