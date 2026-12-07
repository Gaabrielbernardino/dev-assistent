import type { CSSProperties, ReactNode } from "react";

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
  return (
    <svg
      className={`ui-spinner shrink-0 ${className}`}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="2"
      />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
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
      {loading ? <UiSpinner className="h-3 w-3" label="" /> : null}
      {loading && loadingText != null ? loadingText : children}
    </span>
  );
}

export function SkeletonPill({ className = "h-6 w-24" }: { className?: string }) {
  return <UiSkeleton className={`rounded-full ${className}`} />;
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
          className="rounded-xl border border-[var(--line)] bg-white/55 px-3 py-2.5"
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
        <div key={index} className="rounded-xl bg-white/80 px-3 py-2.5">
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
      className="page-grid flex h-dvh max-h-dvh flex-col overflow-hidden bg-[var(--paper)] text-[var(--ink)]"
      aria-busy="true"
      aria-live="polite"
    >
      <section className="mx-auto w-full shrink-0 border-b border-[var(--line)] bg-white/45 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <UiSkeleton className="h-14 w-14 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <UiSkeleton className="h-4 w-[min(28rem,70%)] rounded-md" />
            <div className="flex flex-wrap gap-2">
              <SkeletonPill className="h-6 w-28" />
              <SkeletonPill className="h-6 w-20" />
              <SkeletonPill className="h-6 w-24" />
              <SkeletonPill className="h-6 w-16" />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-[minmax(0,0.95fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(240px,28%)_minmax(0,1fr)] lg:grid-rows-1">
        <aside className="flex min-h-0 flex-col border-b border-[var(--line)] bg-[#ecebe6]/70 lg:border-b-0 lg:border-r">
          <div className="shrink-0 border-b border-[var(--line)] px-4 py-3 sm:px-5">
            <UiSkeleton className="h-5 w-24 rounded-md" />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden px-3 py-3 sm:px-4">
            <SkeletonListRows count={5} />
          </div>
          <div className="shrink-0 border-t border-[var(--line)] bg-[#e6e5df]/95 px-3 py-3 sm:px-4">
            <UiSkeleton className="h-[5.5rem] w-full rounded-xl" />
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col bg-white/55 px-3 py-3 sm:px-4">
          <div className="mb-3 space-y-2 border-b border-[var(--line)] pb-3">
            <UiSkeleton className="h-3 w-28 rounded-md" />
            <UiSkeleton className="h-7 w-[min(36rem,85%)] rounded-md" />
            <div className="flex flex-wrap gap-2 pt-1">
              <SkeletonPill className="h-6 w-16" />
              <SkeletonPill className="h-6 w-24" />
              <SkeletonPill className="h-6 w-20" />
            </div>
          </div>
          <div className="space-y-3">
            <UiSkeleton className="h-28 w-full rounded-2xl" />
            <div className="grid gap-2.5 sm:grid-cols-2">
              <UiSkeleton className="h-16 w-full rounded-2xl" />
              <UiSkeleton className="h-16 w-full rounded-2xl" />
              <UiSkeleton className="h-16 w-full rounded-2xl" />
              <UiSkeleton className="h-16 w-full rounded-2xl" />
            </div>
          </div>
        </section>
      </div>
      <span className="sr-only">Carregando mesa…</span>
    </main>
  );
}
