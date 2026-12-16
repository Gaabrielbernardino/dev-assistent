import {
  getReliabilityMetrics,
  type ReliabilityMetrics,
} from "@/lib/api";
import { useEffect, useState } from "react";

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function formatMs(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  return `${Math.round(min / 60)} h`;
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export function ReliabilityPanel() {
  const [days, setDays] = useState<7 | 30>(30);
  const [metrics, setMetrics] = useState<ReliabilityMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getReliabilityMetrics({ from: daysAgoIso(days) })
      .then((next) => {
        if (!cancelled) {
          setMetrics(next);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Falha ao carregar métricas",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  return (
    <div className="ui-card overflow-hidden">
      <header className="ui-card-header">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight">
            Confiabilidade
          </h2>
          <div className="flex gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-0.5 shadow-[var(--glass-highlight)] backdrop-blur-xl">
            {([7, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  days === d
                    ? "bg-[var(--glass-selected)] text-fg shadow-card"
                    : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
      </header>

      {error ? (
        <p className="m-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {loading || !metrics ? (
        <p className="p-4 text-sm text-fg-muted">Carregando métricas…</p>
      ) : (
        <div className="space-y-4 p-4">
          <p className="text-[11px] text-fg-muted">
            Sem utterance, paths ou resumos — só taxas e tempos agregados.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Solicitações"
              value={String(metrics.totals.orders)}
            />
            <MetricCard
              label="Sucesso"
              value={pct(metrics.totals.successRate)}
            />
            <MetricCard
              label="TTR mediano"
              value={formatMs(metrics.totals.medianTimeToResolutionMs)}
            />
            <MetricCard
              label="Confirmação"
              value={pct(metrics.totals.confirmationRate)}
            />
            <MetricCard
              label="Cancelados"
              value={pct(metrics.totals.cancelRate)}
            />
            <MetricCard
              label="Recusados"
              value={pct(metrics.totals.rejectRate)}
            />
          </div>

          {metrics.byIntent.length > 0 ? (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">
                Por tipo de solicitação
              </h3>
              <ul className="space-y-1.5">
                {metrics.byIntent.slice(0, 8).map((row) => (
                  <li
                    key={row.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-subtle/40 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-fg">{row.key}</span>
                    <span className="tabular-nums text-fg-muted">
                      {row.orders} · {pct(row.successRate)} ok · TTR{" "}
                      {formatMs(row.medianTimeToResolutionMs)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {metrics.byInterpretationError.length > 0 ? (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">
                Falhas de interpretação
              </h3>
              <ul className="space-y-1.5">
                {metrics.byInterpretationError.map((row) => (
                  <li
                    key={row.code}
                    className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-fg">{row.code}</span>
                    <span className="tabular-nums text-fg-muted">{row.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {(metrics.byHighImpactSource?.length ?? 0) > 0 ? (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">
                Alto impacto por origem
              </h3>
              <ul className="space-y-1.5">
                {metrics.byHighImpactSource.map((row) => (
                  <li
                    key={row.source}
                    className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-fg">{row.source}</span>
                    <span className="tabular-nums text-fg-muted">{row.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-subtle/40 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-fg-muted">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums tracking-tight text-fg">
        {value}
      </p>
    </div>
  );
}
