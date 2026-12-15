/**
 * Animated branching file tree (line / pill).
 * Seleção com store fino (só 2 itens re-renderizam); hover via CSS.
 */

import {
  createContext,
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ButtonHTMLAttributes,
  ComponentType,
  HTMLAttributes,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from "react";
import { LayoutGroup, motion } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type TreeVariant = "line" | "pill";

interface TreeActionsValue {
  variant: TreeVariant;
  activeColor: string;
  onSelect: (id: string) => void;
}

type SelectionListener = () => void;

interface SelectionStore {
  get: () => string | null;
  set: (id: string | null) => void;
  subscribe: (listener: SelectionListener) => () => void;
  /** Só notifica se o status selected deste id mudou. */
  subscribeId: (id: string, listener: SelectionListener) => () => void;
}

function createSelectionStore(initial: string | null): SelectionStore {
  let current = initial;
  const listeners = new Set<SelectionListener>();
  return {
    get: () => current,
    set: (id) => {
      if (current === id) return;
      current = id;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeId: (id, listener) => {
      let wasSelected = current === id;
      const wrapped: SelectionListener = () => {
        const now = current === id;
        if (now !== wasSelected) {
          wasSelected = now;
          listener();
        }
      };
      listeners.add(wrapped);
      return () => {
        listeners.delete(wrapped);
      };
    },
  };
}

const TreeActionsContext = createContext<TreeActionsValue | null>(null);
const SelectionStoreContext = createContext<SelectionStore | null>(null);

function useTreeActions() {
  const context = useContext(TreeActionsContext);
  if (!context) {
    throw new Error("Tree components must be rendered within a TreeView.");
  }
  return context;
}

function useSelectionStore() {
  const store = useContext(SelectionStoreContext);
  if (!store) {
    throw new Error("Tree components must be rendered within a TreeView.");
  }
  return store;
}

function useIsSelected(id: string): boolean {
  const store = useSelectionStore();
  return useSyncExternalStore(
    (listener) => store.subscribeId(id, listener),
    () => store.get() === id,
    () => store.get() === id,
  );
}

function useSelectedId(): string | null {
  const store = useSelectionStore();
  return useSyncExternalStore(
    store.subscribe,
    store.get,
    store.get,
  );
}

interface TreeSvgLinesProps {
  offsets: number[];
  selectedOffset: number | null;
  variant: TreeVariant;
  activeColor: string;
  className?: string;
}

export const TreeSvgLines = memo(function TreeSvgLines({
  offsets,
  selectedOffset,
  variant,
  activeColor,
  className,
}: TreeSvgLinesProps) {
  if (offsets.length === 0) {
    return null;
  }

  const lastOffset = offsets[offsets.length - 1]!;
  const totalHeight = lastOffset + 1;
  const lastV = lastOffset - 5;

  return (
    <svg
      aria-hidden="true"
      width="12"
      height={totalHeight}
      viewBox={`0 0 12 ${totalHeight}`}
      fill="none"
      className={cn(
        "pointer-events-none absolute top-0 left-[12.5px] z-10 select-none text-line",
        className,
      )}
    >
      <path d={`M0.5 0 V${lastV}`} stroke="currentColor" strokeWidth="1" />

      {offsets.map((y, index) => {
        const v = y - 5;
        return (
          <path
            key={index}
            d={`M0.5 ${v} Q0.5 ${y} 5.5 ${y} H11.5`}
            stroke="currentColor"
            strokeWidth="1"
          />
        );
      })}

      {variant === "line" && selectedOffset !== null ? (
        <motion.path
          d={`M0.5 0 V${selectedOffset - 5} Q0.5 ${selectedOffset} 5.5 ${selectedOffset} H11.5`}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          className={activeColor}
          initial={false}
          animate={{
            d: `M0.5 0 V${selectedOffset - 5} Q0.5 ${selectedOffset} 5.5 ${selectedOffset} H11.5`,
          }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
        />
      ) : null}
    </svg>
  );
});

function offsetsEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function escapeAttr(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export interface TreeListProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function TreeList({ children, className, ...props }: TreeListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [offsets, setOffsets] = useState<number[]>([]);
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const { variant, activeColor } = useTreeActions();
  const selectedId = useSelectedId();

  const measure = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;

    const directChildren = Array.from(root.children).filter(
      (el) => el.tagName !== "svg",
    ) as HTMLElement[];
    const nextOffsets = directChildren.map((child) => child.offsetTop + 14);
    setOffsets((prev) => (offsetsEqual(prev, nextOffsets) ? prev : nextOffsets));

    if (!selectedId) {
      setSelectedOffset((prev) => (prev === null ? prev : null));
      return;
    }

    const selectedEl = root.querySelector(
      `[data-tree-item="true"][data-tree-id="${escapeAttr(selectedId)}"]`,
    );
    if (!selectedEl) {
      setSelectedOffset((prev) => (prev === null ? prev : null));
      return;
    }

    let next: number | null = null;
    for (const child of directChildren) {
      if (child === selectedEl || child.contains(selectedEl)) {
        next = child.offsetTop + 14;
        break;
      }
    }
    setSelectedOffset((prev) => (prev === next ? prev : next));
  }, [selectedId]);

  useLayoutEffect(() => {
    measure();
    const root = containerRef.current;
    if (!root) return;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };

    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(root);
    return () => {
      resizeObserver.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [measure, children]);

  return (
    <div
      ref={containerRef}
      role="group"
      className={cn("relative flex flex-col gap-px", className)}
      {...props}
    >
      <TreeSvgLines
        offsets={offsets}
        selectedOffset={selectedOffset}
        variant={variant}
        activeColor={activeColor}
      />
      {children}
    </div>
  );
}

export interface TreeItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  id: string;
  label: string;
  icon?: LucideIcon | ComponentType<{ className?: string }>;
  leading?: ReactNode;
  badge?: string;
  badgeClassName?: string;
  trailing?: ReactNode;
  disabled?: boolean;
}

const TreeItemInner = forwardRef<HTMLButtonElement, TreeItemProps>(
  (
    {
      id,
      label,
      icon: Icon,
      leading,
      badge,
      badgeClassName,
      trailing,
      disabled,
      className,
      onClick,
      ...props
    },
    ref,
  ) => {
    const { variant, activeColor, onSelect } = useTreeActions();
    const isSelected = useIsSelected(id);

    const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
      if (disabled) {
        event.preventDefault();
        return;
      }
      onSelect(id);
      onClick?.(event);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (!disabled) {
          onSelect(id);
        }
      }
    };

    return (
      <button
        ref={ref}
        type="button"
        role="treeitem"
        data-tree-item="true"
        data-tree-id={id}
        aria-selected={isSelected}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cn(
          "group relative flex h-7 cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 pl-7 text-left text-[12px] outline-none select-none",
          "hover:bg-[var(--glass-hover)]",
          "focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent",
          isSelected ? "font-medium text-fg" : "font-normal text-fg-muted",
          disabled ? "pointer-events-none cursor-not-allowed opacity-40" : null,
          className,
        )}
        {...props}
      >
        {variant === "pill" && isSelected ? (
          <motion.div
            layoutId="tree-selected-pill"
            className="pointer-events-none absolute inset-0 z-0 rounded-md bg-subtle"
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          />
        ) : null}

        <div className="relative z-10 flex min-w-0 items-center gap-1.5">
          {leading ? (
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {leading}
            </span>
          ) : Icon ? (
            <Icon
              className={cn(
                "size-3.5 shrink-0",
                isSelected
                  ? variant === "line"
                    ? activeColor
                    : "text-fg"
                  : "text-fg-muted group-hover:text-fg",
              )}
            />
          ) : null}

          <span className="truncate leading-none group-hover:text-fg">
            {label}
          </span>
        </div>

        <div className="relative z-10 ml-auto flex shrink-0 items-center gap-1.5">
          {trailing}
          {badge ? (
            <span
              className={cn(
                "rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-tight uppercase",
                badgeClassName ?? "bg-accent/10 text-accent dark:bg-accent/15",
              )}
            >
              {badge}
            </span>
          ) : null}
        </div>
      </button>
    );
  },
);

TreeItemInner.displayName = "TreeItem";

export const TreeItem = memo(TreeItemInner);

export interface TreeFolderProps extends HTMLAttributes<HTMLDivElement> {
  id: string;
  label: string;
  icon?: LucideIcon | ComponentType<{ className?: string }>;
  leading?: ReactNode;
  badge?: string;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}

function TreeFolderInner({
  id,
  label,
  icon: CustomIcon,
  leading,
  badge,
  defaultExpanded = false,
  expanded: expandedProp,
  onExpandedChange,
  children,
  disabled,
  className,
  ...props
}: TreeFolderProps) {
  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState(defaultExpanded);
  const isControlled = expandedProp !== undefined;
  const isExpanded = isControlled ? Boolean(expandedProp) : uncontrolledExpanded;
  const contentId = useId();
  const Icon = CustomIcon || (isExpanded ? FolderOpen : Folder);

  const setExpanded = (next: boolean) => {
    if (!isControlled) setUncontrolledExpanded(next);
    onExpandedChange?.(next);
  };

  const handleToggle = () => {
    if (!disabled) {
      setExpanded(!isExpanded);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleToggle();
    } else if (event.key === "ArrowRight" && !isExpanded) {
      event.preventDefault();
      setExpanded(true);
    } else if (event.key === "ArrowLeft" && isExpanded) {
      event.preventDefault();
      setExpanded(false);
    }
  };

  return (
    <div
      className={cn("flex flex-col gap-px", className)}
      data-tree-id={id}
      {...props}
    >
      <button
        type="button"
        role="treeitem"
        aria-expanded={isExpanded}
        aria-controls={contentId}
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={cn(
          "group relative flex h-7 cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 pl-7 text-left text-[12px] font-normal text-fg-muted outline-none select-none",
          "hover:bg-[var(--glass-hover)]",
          "focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent",
          disabled ? "pointer-events-none cursor-not-allowed opacity-40" : null,
        )}
      >
        <div className="relative z-10 flex min-w-0 items-center gap-1.5">
          {leading ? (
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {leading}
            </span>
          ) : (
            <Icon className="size-3.5 shrink-0 text-fg-muted group-hover:text-fg" />
          )}
          <span className="truncate leading-none group-hover:text-fg">
            {label}
          </span>
        </div>

        <div className="relative z-10 flex items-center gap-1">
          {badge ? (
            <span className="shrink-0 rounded bg-accent/10 px-1 py-0.5 text-[9px] font-bold tracking-tight uppercase text-accent dark:bg-accent/15">
              {badge}
            </span>
          ) : null}
          <ChevronRight
            className={cn(
              "size-3 shrink-0 text-fg-muted transition-transform duration-150 group-hover:text-fg",
              isExpanded ? "rotate-90" : null,
            )}
          />
        </div>
      </button>

      <div
        id={contentId}
        aria-hidden={!isExpanded}
        className={cn(
          "grid pl-4 transition-[grid-template-rows,opacity] duration-150 ease-out",
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          {isExpanded ? <TreeList>{children}</TreeList> : null}
        </div>
      </div>
    </div>
  );
}

export const TreeFolder = memo(TreeFolderInner);

export interface TreeSectionProps {
  title: string;
  defaultExpanded?: boolean;
  children: ReactNode;
  className?: string;
}

export function TreeSection({
  title,
  defaultExpanded = true,
  children,
  className,
}: TreeSectionProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const contentId = useId();

  const handleToggle = () => {
    setIsExpanded((prev) => !prev);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleToggle();
    }
  };

  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={contentId}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className="group flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left outline-none hover:text-fg focus-visible:ring-1 focus-visible:ring-accent/40"
      >
        <span className="text-[11px] font-semibold tracking-wider uppercase text-fg-muted group-hover:text-fg">
          {title}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 text-fg-muted transition-transform duration-150 group-hover:text-fg",
            !isExpanded ? "-rotate-90" : null,
          )}
        />
      </button>

      <div
        id={contentId}
        aria-hidden={!isExpanded}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-150 ease-out",
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          {isExpanded ? <TreeList>{children}</TreeList> : null}
        </div>
      </div>
    </div>
  );
}

export interface TreeViewProps
  extends Omit<HTMLAttributes<HTMLElement>, "onSelect"> {
  selectedId?: string | null;
  defaultSelectedId?: string;
  variant?: TreeVariant;
  activeColor?: string;
  onSelect?: (id: string) => void;
  children: ReactNode;
}

export function TreeView({
  selectedId: controlledSelectedId,
  defaultSelectedId,
  variant = "line",
  activeColor = "text-accent",
  onSelect: controlledOnSelect,
  children,
  className,
  ...props
}: TreeViewProps) {
  const storeRef = useRef<SelectionStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createSelectionStore(
      controlledSelectedId !== undefined
        ? controlledSelectedId
        : defaultSelectedId || null,
    );
  }
  const store = storeRef.current;

  useEffect(() => {
    if (controlledSelectedId !== undefined) {
      store.set(controlledSelectedId);
    }
  }, [controlledSelectedId, store]);

  const onSelectRef = useRef(controlledOnSelect);
  onSelectRef.current = controlledOnSelect;

  const handleSelect = useCallback(
    (id: string) => {
      if (controlledSelectedId === undefined) {
        store.set(id);
      }
      onSelectRef.current?.(id);
    },
    [controlledSelectedId, store],
  );

  const actionsValue = useMemo(
    () => ({
      variant,
      activeColor,
      onSelect: handleSelect,
    }),
    [variant, activeColor, handleSelect],
  );

  const nav = (
    <nav
      role="tree"
      aria-orientation="vertical"
      className={cn("flex w-full flex-col gap-px px-1 select-none", className)}
      {...props}
    >
      {children}
    </nav>
  );

  return (
    <TreeActionsContext.Provider value={actionsValue}>
      <SelectionStoreContext.Provider value={store}>
        {variant === "pill" ? (
          <LayoutGroup id="tree-pill">{nav}</LayoutGroup>
        ) : (
          nav
        )}
      </SelectionStoreContext.Provider>
    </TreeActionsContext.Provider>
  );
}
