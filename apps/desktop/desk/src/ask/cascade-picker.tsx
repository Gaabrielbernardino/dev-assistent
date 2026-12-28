import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** Opção da coluna lateral (nível / preferência). */
export type CascadeLevelOption = {
  key: string;
  label: string;
  title?: string;
  active: boolean;
  onSelect: () => void;
};

export type CascadeLevels = {
  heading: string;
  options: CascadeLevelOption[];
};

export type CascadeItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Linha fraca abaixo do rótulo. */
  description?: string;
  title?: string;
  /** Com níveis: hover/foco abre a coluna lateral; clique só foca. */
  levels?: CascadeLevels | null;
  /** Sem níveis: clique escolhe e fecha. */
  onSelect?: () => void;
};

/**
 * Dropdown em cascata (padrão do seletor de modelos): chip + lista; itens com
 * níveis mostram “›” e, no hover/foco, abrem uma coluna lateral de níveis.
 */
export function CascadePicker({
  chip,
  chipTitle,
  heading,
  items,
  selectedId,
  disabled,
  footer,
  listClassName = "min-w-[13.5rem]",
  onRefresh,
  refreshOnOpen,
}: {
  chip: ReactNode;
  chipTitle?: string;
  heading: string;
  items: CascadeItem[];
  selectedId: string;
  disabled?: boolean;
  footer?: ReactNode;
  listClassName?: string;
  /** Mostra o botão “Atualizar” no topo da lista. */
  onRefresh?: () => void | Promise<void>;
  /** Também atualiza sozinho cada vez que a lista abre. */
  refreshOnOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

  const focusId = draftId || selectedId;
  const focusItem = items.find((item) => item.id === focusId) ?? null;
  const levels =
    focusItem?.levels && focusItem.levels.options.length > 0
      ? focusItem.levels
      : null;

  function close() {
    setOpen(false);
    setDraftId(null);
  }

  function refresh() {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    void Promise.resolve(onRefresh()).finally(() => setRefreshing(false));
  }

  function toggle() {
    if (!open && refreshOnOpen) refresh();
    setOpen(!open);
  }

  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setDraftId(null);
    }
  }, [disabled]);

  useEffect(() => {
    if (!open) {
      setDraftId(null);
      return;
    }
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;

  function preview(id: string) {
    setDraftId(id);
  }

  function pick(item: CascadeItem) {
    if (item.levels && item.levels.options.length > 0) {
      setDraftId(item.id);
      return;
    }
    item.onSelect?.();
    close();
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={toggle}
        title={chipTitle}
        className={`inline-flex max-w-[16rem] items-center gap-1.5 ui-chip text-fg transition disabled:opacity-45 ${
          open ? "ui-chip-open" : "ui-chip-idle"
        }`}
      >
        {chip}
      </button>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 top-[calc(100%+0.5rem)] z-[60] flex origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden ui-popover"
        >
          <div className="flex">
            <div className={`flex flex-col ${listClassName}`}>
              <div className="flex items-center justify-between gap-2 px-3.5 pb-1.5 pt-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
                  {heading}
                </p>
                {onRefresh ? (
                  <button
                    type="button"
                    disabled={refreshing}
                    className="rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-55"
                    onClick={refresh}
                  >
                    {refreshing ? "Atualizando…" : "Atualizar"}
                  </button>
                ) : null}
              </div>
              <ul
                role="listbox"
                aria-label={heading}
                className="max-h-72 overflow-y-auto px-1.5 pb-1.5 pt-1"
              >
                {items.map((item) => {
                  const active = item.id === focusId;
                  const hasLevels = Boolean(item.levels?.options.length);
                  return (
                    <li
                      key={item.id}
                      onMouseEnter={() => preview(item.id)}
                      onFocus={() => preview(item.id)}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        disabled={disabled}
                        onClick={() => pick(item)}
                        title={item.title}
                        className={`ui-menu-item group flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition duration-150 disabled:cursor-not-allowed ${
                          active ? "text-fg ring-1 ring-fg/15" : "text-fg"
                        }`}
                        data-selected={active ? "true" : undefined}
                      >
                        <span className="flex min-w-0 flex-col gap-0.5 transition group-hover:translate-x-0.5">
                          <span className="flex min-w-0 items-center gap-2 font-medium">
                            {item.icon}
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.description ? (
                            <span className="text-[11px] leading-snug text-fg-muted">
                              {item.description}
                            </span>
                          ) : null}
                        </span>
                        {hasLevels ? (
                          <span
                            aria-hidden
                            className={`text-[10px] transition duration-150 ${
                              active
                                ? "translate-x-0.5 text-success"
                                : "text-fg/30 group-hover:translate-x-0.5 group-hover:text-fg/60"
                            }`}
                          >
                            ›
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {levels ? (
              <div
                role="listbox"
                aria-label={levels.heading}
                className="max-h-72 min-w-[8.5rem] overflow-y-auto border-l border-line px-1.5 pb-1.5 pt-0"
              >
                <p className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg/40">
                  {levels.heading}
                </p>
                {levels.options.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="option"
                    aria-selected={option.active}
                    disabled={disabled}
                    title={option.title}
                    onClick={() => {
                      option.onSelect();
                      close();
                    }}
                    className={`ui-menu-item flex w-full px-2.5 py-2 text-left text-xs font-medium text-fg disabled:cursor-not-allowed disabled:opacity-45 ${
                      option.active ? "ring-1 ring-fg/15" : ""
                    }`}
                    data-selected={option.active ? "true" : undefined}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {footer ? (
            <p className="border-t border-line px-3.5 py-2.5 text-[11px] leading-snug text-fg-muted">
              {footer}
            </p>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
