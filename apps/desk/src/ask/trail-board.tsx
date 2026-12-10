import { useCallback, useEffect, useState } from "react";
import {
  ensureTrailWorktree,
  getTrailBoard,
  type TrailBoard,
  type TrailLane,
  type TrailWorkerCard,
} from "@/lib/api";
import { brandIconClassName, providerIconSrc } from "./agent-icons";
import { UiSpinner } from "./loading-ui";

const LANE_META: {
  id: TrailLane;
  label: string;
  reserved?: boolean;
}[] = [
  { id: "planned", label: "Planejado" },
  { id: "working", label: "Em curso" },
  { id: "needs_you", label: "Precisa de você" },
  { id: "in_review", label: "Em review", reserved: true },
  { id: "ready_to_merge", label: "Pronto p/ merge", reserved: true },
  { id: "done", label: "Concluído" },
];

type TrailBoardViewProps = {
  projectSlug: string | null;
  projectName?: string | null;
  disabled?: boolean;
  onOpenWorker: (card: TrailWorkerCard) => void;
};

export function TrailBoardView({
  projectSlug,
  projectName,
  disabled,
  onOpenWorker,
}: TrailBoardViewProps) {
  const [board, setBoard] = useState<TrailBoard | null>(null);
  const [loading, setLoading] = useState(false);
  const [isolatingId, setIsolatingId] = useState<string | null>(null);
  const [isolatingAll, setIsolatingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!projectSlug) {
      setBoard(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setBoard(await getTrailBoard(projectSlug));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar a Trilha");
      setBoard(null);
    } finally {
      setLoading(false);
    }
  }, [projectSlug]);

  useEffect(() => {
    void refresh();
    if (!projectSlug) return;
    const timer = window.setInterval(() => void refresh(), 8_000);
    return () => window.clearInterval(timer);
  }, [projectSlug, refresh]);

  async function isolateCard(card: TrailWorkerCard) {
    setIsolatingId(card.workSessionId);
    setError(null);
    try {
      await ensureTrailWorktree(card.workSessionId);
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao criar worktree",
      );
    } finally {
      setIsolatingId(null);
    }
  }

  async function isolateAllMissing() {
    if (!board) return;
    const missing = Object.values(board.columns)
      .flat()
      .filter((card) => !card.worktreePath);
    if (missing.length === 0) return;
    setIsolatingAll(true);
    setError(null);
    try {
      for (const card of missing) {
        await ensureTrailWorktree(card.workSessionId);
      }
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao isolar workers",
      );
    } finally {
      setIsolatingAll(false);
    }
  }

  if (!projectSlug) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="ui-card max-w-md px-5 py-6 text-center">
          <h2 className="text-base font-semibold text-fg">Trilha</h2>
          <p className="mt-2 text-sm text-fg-muted">
            Selecione um projeto para ver as sessões no board.
          </p>
        </div>
      </div>
    );
  }

  const needsYou = board?.totals.needs_you ?? 0;
  const allCards = board ? Object.values(board.columns).flat() : [];
  const totalCards = allCards.length;
  const missingWorktrees = allCards.filter((c) => !c.worktreePath).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="ui-eyebrow">Trilha</p>
          <h2 className="truncate text-sm font-semibold text-fg">
            {projectName ?? projectSlug}
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {totalCards === 0
              ? "Nenhuma sessão ainda — use Ask para criar a primeira."
              : `${totalCards} worker${totalCards === 1 ? "" : "s"} · lanes por fatos`}
            {needsYou > 0
              ? ` · ${needsYou} precisa${needsYou === 1 ? "" : "m"} de você`
              : ""}
            {missingWorktrees > 0
              ? ` · ${missingWorktrees} sem worktree`
              : totalCards > 0
                ? " · worktrees ok"
                : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {missingWorktrees > 0 ? (
            <button
              type="button"
              className="ui-btn ui-btn-sm ui-btn-secondary"
              disabled={disabled || isolatingAll || loading}
              onClick={() => void isolateAllMissing()}
            >
              {isolatingAll ? (
                <UiSpinner className="h-3.5 w-3.5" label="" />
              ) : null}
              Isolar worktrees
            </button>
          ) : null}
          <button
            type="button"
            className="ui-btn ui-btn-sm ui-btn-secondary"
            disabled={disabled || loading}
            onClick={() => void refresh()}
          >
            {loading ? <UiSpinner className="h-3.5 w-3.5" label="" /> : null}
            Atualizar
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-4 mt-3 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-5"
        >
          {error}
        </p>
      ) : null}

      <div className="history-scroll min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-3 py-3 sm:px-4">
        <div className="flex h-full min-h-[18rem] gap-3">
          {LANE_META.map((lane) => {
            const cards = board?.columns[lane.id] ?? [];
            return (
              <section
                key={lane.id}
                className="ui-card flex w-[min(17.5rem,78vw)] shrink-0 flex-col overflow-hidden"
                aria-label={lane.label}
              >
                <header className="flex items-center justify-between gap-2 border-b border-line/60 px-3 py-2.5">
                  <h3 className="text-xs font-semibold text-fg">{lane.label}</h3>
                  <span className="tabular-nums text-[11px] text-fg-muted">
                    {cards.length}
                  </span>
                </header>
                <ul className="history-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                  {cards.length === 0 ? (
                    <li className="px-2 py-6 text-center text-[11px] text-fg/40">
                      {lane.reserved
                        ? "Reservado (Fatia D)"
                        : loading
                          ? "…"
                          : "Vazio"}
                    </li>
                  ) : (
                    cards.map((card) => (
                      <li key={card.id}>
                        <TrailCard
                          card={card}
                          disabled={disabled}
                          isolating={isolatingId === card.workSessionId}
                          onOpen={() => onOpenWorker(card)}
                          onIsolate={() => void isolateCard(card)}
                        />
                      </li>
                    ))
                  )}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TrailCard({
  card,
  disabled,
  isolating,
  onOpen,
  onIsolate,
}: {
  card: TrailWorkerCard;
  disabled?: boolean;
  isolating?: boolean;
  onOpen: () => void;
  onIsolate: () => void;
}) {
  return (
    <div
      className={`ui-menu-item w-full px-2.5 py-2.5 ${
        card.lane === "needs_you" ? "ring-1 ring-warning/35" : ""
      }`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        className="w-full text-left disabled:opacity-45"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium text-fg">
            {card.title}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={providerIconSrc(card.agentProvider)}
            alt=""
            width={14}
            height={14}
            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${brandIconClassName(providerIconSrc(card.agentProvider))}`}
          />
        </span>
        {card.branch ? (
          <span className="mt-1 block truncate font-mono text-[10px] text-fg-muted">
            {card.branch}
          </span>
        ) : (
          <span className="mt-1 block text-[10px] text-fg/40">
            Sem branch isolada
          </span>
        )}
        {card.progressPhase ? (
          <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-fg/55">
            {card.progressPhase}
          </span>
        ) : null}
        {card.highImpact ? (
          <span className="mt-1.5 inline-flex rounded-full bg-warning/12 px-1.5 py-0.5 text-[10px] font-medium text-warning">
            Alto impacto
          </span>
        ) : null}
        {card.errorMessage ? (
          <span className="mt-1 line-clamp-2 text-[11px] text-danger">
            {card.errorMessage}
          </span>
        ) : null}
      </button>
      {!card.worktreePath ? (
        <button
          type="button"
          disabled={disabled || isolating}
          onClick={onIsolate}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-fg-muted transition hover:bg-fg/6 hover:text-fg disabled:opacity-45"
        >
          {isolating ? <UiSpinner className="h-3 w-3" label="" /> : null}
          Isolar worktree
        </button>
      ) : (
        <p
          className="mt-1.5 truncate font-mono text-[9px] text-fg/35"
          title={card.worktreePath}
        >
          wt · {card.worktreePath.split(/[/\\]/).slice(-2).join("/")}
        </p>
      )}
    </div>
  );
}
