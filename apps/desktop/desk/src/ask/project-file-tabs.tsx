import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ProjectFileView } from "./project-file-view";

export type ProjectFileTab = {
  path: string;
  startEditing?: boolean;
  returnToDiff?: boolean;
  /** Incrementa ao pedir Editar de novo na mesma aba. */
  editEpoch?: number;
};

export type ProjectFileTabsHandle = {
  /** Pede fechamento da aba (confirma se houver alterações não salvas). */
  requestClose: (path: string) => void;
};

function fileTabLabel(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || normalized;
}

export const ProjectFileTabs = forwardRef<
  ProjectFileTabsHandle,
  {
    projectSlug: string;
    workSessionId?: string | null;
    tabs: ProjectFileTab[];
    activePath: string;
    onSelectTab: (path: string) => void;
    onCloseTab: (path: string) => void;
    onSaved?: () => void;
    onShowDiff?: (path: string) => void;
  }
>(function ProjectFileTabs(
  {
    projectSlug,
    workSessionId = null,
    tabs,
    activePath,
    onSelectTab,
    onCloseTab,
    onSaved,
    onShowDiff,
  },
  ref,
) {
  const closeHandlersRef = useRef<Map<string, () => void>>(new Map());
  const [dirtyPaths, setDirtyPaths] = useState<Set<string>>(() => new Set());

  useImperativeHandle(
    ref,
    () => ({
      requestClose(path: string) {
        const handler = closeHandlersRef.current.get(path);
        if (handler) {
          handler();
          return;
        }
        onCloseTab(path);
      },
    }),
    [onCloseTab],
  );

  useEffect(() => {
    setDirtyPaths((prev) => {
      const open = new Set(tabs.map((tab) => tab.path));
      let changed = false;
      const next = new Set<string>();
      for (const path of prev) {
        if (open.has(path)) next.add(path);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [tabs]);

  function markDirty(path: string, dirty: boolean) {
    setDirtyPaths((prev) => {
      const has = prev.has(path);
      if (dirty && has) return prev;
      if (!dirty && !has) return prev;
      const next = new Set(prev);
      if (dirty) next.add(path);
      else next.delete(path);
      return next;
    });
  }

  function requestCloseTab(path: string) {
    const handler = closeHandlersRef.current.get(path);
    if (handler) {
      handler();
      return;
    }
    onCloseTab(path);
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div
        role="tablist"
        aria-label="Arquivos abertos"
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line/70 bg-surface/80 px-2 py-1.5 backdrop-blur-xl sm:px-3"
      >
        {tabs.map((tab) => {
          const active = tab.path === activePath;
          const dirty = dirtyPaths.has(tab.path);
          const label = fileTabLabel(tab.path);
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={active}
              title={tab.path}
              className={`group inline-flex h-8 max-w-[14rem] shrink-0 items-center overflow-hidden rounded-md border text-[12px] transition ${
                active
                  ? "border-line-strong bg-subtle text-fg"
                  : "border-transparent text-fg-muted hover:border-line hover:bg-[var(--glass-hover)] hover:text-fg"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTab(tab.path)}
                className="flex h-full min-w-0 items-center gap-1.5 px-2.5"
              >
                {dirty ? (
                  <span
                    aria-hidden
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                    title="Alterações não salvas"
                  />
                ) : null}
                <span className="truncate font-mono">{label}</span>
              </button>
              <button
                type="button"
                title={`Fechar ${label}`}
                aria-label={`Fechar ${label}`}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  requestCloseTab(tab.path);
                }}
                className="flex h-full w-6 shrink-0 items-center justify-center text-fg-muted opacity-0 transition hover:bg-danger/10 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
              >
                <CloseTabIcon />
              </button>
            </div>
          );
        })}
      </div>

      <div className="relative min-h-0 flex-1">
        {tabs.map((tab) => {
          const active = tab.path === activePath;
          return (
            <div
              key={tab.path}
              className={
                active ? "absolute inset-0 flex flex-col" : "hidden"
              }
              aria-hidden={!active}
            >
              <ProjectFileView
                projectSlug={projectSlug}
                workSessionId={workSessionId}
                path={tab.path}
                startEditing={Boolean(tab.startEditing)}
                editEpoch={tab.editEpoch ?? 0}
                hidePathChrome
                active={active}
                onDirtyChange={(dirty) => markDirty(tab.path, dirty)}
                registerCloseHandler={(close) => {
                  if (close) {
                    closeHandlersRef.current.set(tab.path, close);
                  } else {
                    closeHandlersRef.current.delete(tab.path);
                  }
                }}
                onClose={() => onCloseTab(tab.path)}
                onSaved={onSaved}
                onShowDiff={
                  tab.returnToDiff && onShowDiff
                    ? () => onShowDiff(tab.path)
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </div>
  );
});

function CloseTabIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}
