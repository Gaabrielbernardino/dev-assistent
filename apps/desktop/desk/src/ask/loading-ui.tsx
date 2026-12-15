import type { CSSProperties, ReactNode } from "react";
import { StatusOrb } from "./panel-thinking-orbs";

export function UiSkeleton({
  className = "",
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden
      className={`ui-skeleton block ${className}`}
      style={style}
    />
  );
}

export function UiSpinner({
  className = "h-3.5 w-3.5",
  label = "Carregando",
}: {
  className?: string;
  label?: string;
}) {
  // Mantém API antiga; visual usa Thinking Orbs em tamanho de botão.
  const match = /h-(\d+(?:\.\d+)?)/.exec(className);
  const rem = match ? Number(match[1]) : 3.5;
  const size = Math.max(14, Math.round(rem * 4));
  return (
    <StatusOrb
      state="thinking"
      size={size}
      tone="current"
      label={label || "Carregando"}
      className={className}
    />
  );
}

/** Rótulo de botão com spinner quando `loading` está ativo. */
export function LoadingLabel({
  loading,
  children,
  loadingText,
  className = "",
}: {
  loading?: boolean;
  children: ReactNode;
  loadingText?: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center justify-center gap-1.5 ${className}`}>
      {loading ? (
        <StatusOrb state="thinking" size={14} tone="current" label="Carregando" />
      ) : null}
      {loading && loadingText != null ? loadingText : children}
    </span>
  );
}

export function SkeletonPill({ className = "h-6 w-24" }: { className?: string }) {
  return <UiSkeleton className={`rounded-lg ${className}`} />;
}

export function SkeletonListRows({
  count = 4,
  className = "",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={`space-y-2 ${className}`} aria-busy="true" aria-live="polite">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="rounded-lg px-2.5 py-2"
        >
          <UiSkeleton className="mb-2 h-3.5 w-[72%] rounded-md" />
          <UiSkeleton
            className="h-2.5 rounded-md"
            style={{ width: `${48 + ((index * 17) % 36)}%` }}
          />
        </div>
      ))}
      <span className="sr-only">Carregando…</span>
    </div>
  );
}

export function SkeletonUsageCards({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-live="polite">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rounded-xl bg-surface/80 px-3 py-2.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UiSkeleton className="h-4 w-4 rounded" />
              <UiSkeleton className="h-3.5 w-28 rounded-md" />
            </div>
            <UiSkeleton className="h-5 w-12 rounded-full" />
          </div>
          <UiSkeleton className="mb-1.5 h-2.5 w-20 rounded-md" />
          <UiSkeleton className="h-1.5 w-full rounded-full" />
        </div>
      ))}
      <span className="sr-only">Carregando cotas…</span>
    </div>
  );
}

export function SkeletonBranchRows({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-1 px-1.5 py-2" aria-busy="true" aria-live="polite">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rounded-lg px-2.5 py-2">
          <UiSkeleton
            className="mb-1 h-3 rounded-md"
            style={{ width: `${42 + ((index * 13) % 40)}%` }}
          />
          {index % 2 === 1 ? (
            <UiSkeleton className="h-2 w-16 rounded-md" />
          ) : null}
        </div>
      ))}
      <span className="sr-only">Lendo git…</span>
    </div>
  );
}

export function AskDeskSkeleton() {
  return (
    <main
      className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-transparent text-fg"
      aria-busy="true"
      aria-live="polite"
    >
      <header className="shrink-0 border-b border-line/70 bg-surface/75 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2 px-3 sm:px-4">
          <UiSkeleton className="h-9 w-9 shrink-0 rounded-full" />
          <UiSkeleton className="hidden h-4 w-28 rounded-md md:block" />
          <UiSkeleton className="h-8 w-32 rounded-lg" />
          <UiSkeleton className="ml-auto h-8 w-8 rounded-lg" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line/70 px-3 py-2 sm:px-4">
          <UiSkeleton className="h-8 w-28 rounded-lg" />
          <UiSkeleton className="h-8 w-32 rounded-lg" />
          <UiSkeleton className="h-8 w-20 rounded-lg" />
          <UiSkeleton className="h-8 w-20 rounded-lg" />
          <UiSkeleton className="ml-auto hidden h-3.5 w-56 rounded-md md:block" />
        </div>
      </header>

      <div className="grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,0.95fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(280px,24rem)_minmax(0,1fr)] lg:grid-rows-1">
        <aside className="flex min-h-0 flex-col border-b border-line/70 bg-sidebar/80 backdrop-blur-xl lg:border-b-0 lg:border-r">
          <div className="flex h-11 shrink-0 items-center px-4">
            <UiSkeleton className="h-4 w-20 rounded-md" />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden px-2 sm:px-3">
            <SkeletonListRows count={5} />
          </div>
          <div className="shrink-0 border-t border-line/70 px-3 py-3 sm:px-4">
            <UiSkeleton className="h-[5.5rem] w-full rounded-xl" />
          </div>
        </aside>
        <section className="flex min-h-0 min-w-0 flex-col bg-transparent">
          <div className="shrink-0 space-y-2.5 border-b border-line/70 bg-surface/60 px-4 py-4 backdrop-blur-xl sm:px-6">
            <SkeletonPill className="h-5 w-24" />
            <UiSkeleton className="h-6 w-[min(36rem,85%)] rounded-md" />
          </div>
          <div className="space-y-4 px-4 py-5 sm:px-6">
            <UiSkeleton className="h-36 w-full rounded-xl" />
            <UiSkeleton className="h-28 w-full rounded-xl" />
          </div>
        </section>
      </div>
      <span className="sr-only">Carregando mesa…</span>
    </main>
  );
}
