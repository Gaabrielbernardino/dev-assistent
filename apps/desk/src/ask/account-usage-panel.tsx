import { useEffect, useId, useRef, useState } from "react";
import type {
  AccountUsageSnapshot,
  ProviderAccountUsage,
  UsageBucket,
} from "@/lib/api";
import { listAccountUsage } from "@/lib/api";
import { brandIconClassName, providerIconSrc } from "./agent-icons";
import { LoadingLabel, SkeletonUsageCards } from "./loading-ui";

function formatReset(resetAt: string | null): string | null {
  if (!resetAt) return null;
  const ms = new Date(resetAt).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return "redefinição agora";
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  if (days > 0) return `redefinição em ${days} d ${remH} h`;
  const mins = Math.max(1, Math.floor((ms % 3_600_000) / 60_000));
  if (hours > 0) return `redefinição em ${hours} h ${mins} min`;
  return `redefinição em ${mins} min`;
}

function formatUpdated(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "agora";
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "atualizado agora";
  if (mins < 60) return `atualizado há ${mins} min`;
  const hours = Math.floor(mins / 60);
  return `atualizado há ${hours} h`;
}

function barTone(usedPercent: number): string {
  if (usedPercent >= 100) return "bg-danger";
  if (usedPercent >= 85) return "bg-warning";
  return "bg-success";
}

function UsageIcon({ className }: { className?: string }) {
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
        d="M4 19V5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M4 19h16"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M8 16V11"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 16V8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M16 16V13"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function UsageBar({ bucket }: { bucket: UsageBucket }) {
  const width = Math.max(0, Math.min(100, bucket.usedPercent));
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] text-fg-muted">
          {bucket.label}
        </p>
        <p className="shrink-0 tabular-nums text-[11px] font-medium text-fg">
          {bucket.usedPercent}%
        </p>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-fg/8">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${barTone(bucket.usedPercent)}`}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

function ProviderUsageBlock({ item }: { item: ProviderAccountUsage }) {
  const resetHint =
    item.buckets
      .map((bucket) => formatReset(bucket.resetAt))
      .find(Boolean) || null;

  return (
    <div
      className={`rounded-xl px-3 py-2.5 transition ${
        item.ready ? "bg-surface/80" : "bg-warning/8"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={providerIconSrc(item.provider)}
            alt=""
            width={16}
            height={16}
            className={`h-4 w-4 shrink-0 ${brandIconClassName(providerIconSrc(item.provider))}`}
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg">
              {item.label}
              <span className="font-normal text-fg-muted">
                {" "}
                · {item.planLabel}
              </span>
            </p>
            {resetHint ? (
              <p className="text-[10px] text-fg/45">{resetHint}</p>
            ) : null}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
            item.source === "live"
              ? "bg-success/12 text-success"
              : item.ready
                ? "bg-fg/6 text-fg/55"
                : "bg-warning/14 text-warning"
          }`}
        >
          {item.source === "live"
            ? "ao vivo"
            : item.ready
              ? "estimado"
              : "offline"}
        </span>
      </div>

      {item.buckets.length > 0 ? (
        <div className="mt-2 space-y-2">
          {item.buckets.map((bucket) => (
            <UsageBar key={bucket.id} bucket={bucket} />
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-snug text-fg-muted">
          {item.detail || "Sem barras de cota para este agente."}
        </p>
      )}
    </div>
  );
}

export function AccountUsageMenu() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AccountUsageSnapshot | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelId = useId();

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const next = await listAccountUsage();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar uso");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open]);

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

  const providers = snapshot?.providers ?? [];

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex items-center gap-1.5 ui-chip text-fg transition ${
          open
            ? "ui-chip-open"
            : "ui-chip-idle"
        }`}
      >
        <UsageIcon />
        Uso
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Uso das contas"
          className="absolute left-0 top-[calc(100%+0.5rem)] z-[60] flex w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(32rem,75vh)] origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden ui-popover"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pb-2.5 pt-3">
            <div>
              <p className="text-sm font-semibold text-fg">
                Uso · agentes
              </p>
              <p className="text-[10px] text-fg/45">
                {formatUpdated(snapshot?.updatedAt)}
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void refresh()}
              className="rounded-full px-2.5 py-1 text-[11px] text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-45"
            >
              <LoadingLabel loading={loading} loadingText="Atualizando…">
                Atualizar
              </LoadingLabel>
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-3 pt-1.5">
            {error ? (
              <p className="rounded-xl bg-danger/8 px-3 py-2 text-[12px] text-danger">
                {error}
              </p>
            ) : null}
            {loading && !snapshot ? <SkeletonUsageCards count={3} /> : null}
            {loading && snapshot ? (
              <div className="px-1 pb-1">
                <LoadingLabel
                  loading
                  className="text-[11px] text-fg-muted"
                  loadingText="Atualizando cotas…"
                >
                  Atualizando…
                </LoadingLabel>
              </div>
            ) : null}
            {providers.map((item) => (
              <ProviderUsageBlock key={item.provider} item={item} />
            ))}
          </div>
        </div>
      ) : null}
    </span>
  );
}
