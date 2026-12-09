import { useEffect, useState } from "react";
import type { AgentBackendId, Order } from "@/lib/api";
import { AgentUsagePanel } from "./agent-usage-ui";
import {
  executionStateLabel,
  statusLabel,
  statusTone,
} from "./ask-labels";
import {
  ACTIVITY_LABEL,
  appendActivity,
  classifyActivity,
  type ActivityEntry,
  type ActivityKind,
} from "./agent-activity";
import { TetrisLoader } from "./loader-tetris";
import {
  StatusOrb,
  orderStatusToOrb,
} from "./panel-thinking-orbs";
import {
  ThinkingDots,
  ThinkingText,
  type ThinkingMode,
} from "./thinking-orb";

const PROVIDER_LABEL: Record<AgentBackendId, string> = {
  cursor: "Cursor",
  antigravity: "Antigravity",
  "claude-code": "Claude Code",
  codex: "Codex",
};

function providerLabel(
  id: AgentBackendId | "local" | null | undefined,
): string {
  if (!id) return "Agente";
  if (id === "local") return "Agente local";
  return PROVIDER_LABEL[id] ?? id;
}

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatAgo(seconds: number): string {
  if (seconds < 5) return "agora";
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `há ${minutes} min`;
}

type RunHealth = {
  tone: "ok" | "slow" | "stale" | "critical";
  title: string;
  body: string;
};

function assessRunHealth(input: {
  elapsedSec: number;
  silentSec: number | null;
  hasLiveProgress: boolean;
  providerName: string;
}): RunHealth {
  const silent = input.silentSec ?? 0;
  const name = input.providerName;

  if (input.hasLiveProgress && silent >= 75) {
    return {
      tone: elapsedTone(input.elapsedSec, "stale"),
      title: "Modelo raciocinando entre passos",
      body: `Última ferramenta/arquivo ${formatAgo(silent)}. Em Opus High/Max isso é comum — a mesa só atualiza quando o CLI emite um novo evento. Use Parar se quiser interromper.`,
    };
  }

  if (input.elapsedSec >= 600) {
    return {
      tone: "critical",
      title: "Muito acima do esperado",
      body: "Mais de 10 min. Implementações grandes podem demorar, mas sem progresso recente costuma valer parar e reenviar.",
    };
  }

  if (input.elapsedSec >= 300) {
    return {
      tone: "slow",
      title: "Demorando mais que o usual",
      body: "Pedidos com várias edições ou testes podem passar de 5 min. Acompanhe a atividade abaixo.",
    };
  }

  if (input.elapsedSec >= 120) {
    return {
      tone: "ok",
      title: "Ainda dentro do razoável",
      body: "Mudanças maiores no código costumam levar alguns minutos.",
    };
  }

  return {
    tone: "ok",
    title: "Em andamento",
    body: `${name} está processando este pedido.`,
  };
}

function elapsedTone(
  elapsedSec: number,
  preferred: RunHealth["tone"],
): RunHealth["tone"] {
  if (elapsedSec >= 600) return "critical";
  if (preferred === "stale") return "stale";
  return preferred;
}

/** Banner de phase/executionState — evita “silêncio” estilo Orca. */
export function OrderPhaseBanner({ order }: { order: Order }) {
  const phaseLabel =
    executionStateLabel(order.executionState) ??
    statusLabel(order.status);
  const lastEvent =
    order.agentProgress?.phase ||
    order.message ||
    order.confirmationPrompt ||
    order.reason ||
    null;
  const detail = order.agentProgress?.detail;

  if (order.status === "running") {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-2.5 rounded-xl border border-line bg-surface/80 px-3.5 py-3"
    >
      <StatusOrb
        state={
          order.executionState === "waiting_confirmation"
            ? "waiting"
            : order.executionState === "processing" ||
                order.executionState === "retrying"
              ? "thinking"
              : order.status === "done"
                ? "done"
                : order.status === "failed" || order.status === "error"
                  ? "error"
                  : "idle"
        }
        tone={
          order.executionState === "waiting_confirmation"
            ? "warning"
            : order.status === "done"
              ? "success"
              : order.status === "failed" || order.status === "error"
                ? "destructive"
                : "current"
        }
        size={28}
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-fg">{phaseLabel}</p>
          <StatusPill status={order.status} />
        </div>
        {lastEvent ? (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-muted">
            {lastEvent}
          </p>
        ) : (
          <p className="mt-1 text-xs text-fg-muted">
            Sem evento recente — a mesa ainda acompanha este pedido.
          </p>
        )}
        {detail ? (
          <p className="mt-0.5 line-clamp-1 font-mono text-[11px] text-fg/45">
            {detail}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function StatusPill({
  status,
  size = "sm",
}: {
  status: Order["status"];
  size?: "sm" | "md";
}) {
  const orb = orderStatusToOrb(status);
  const orbSize = size === "md" ? 14 : 12;

  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full font-medium leading-none ${statusTone(status)} ${
        size === "md" ? "px-2 text-[11px]" : "px-1.5 text-[10px]"
      }`}
    >
      <StatusOrb state={orb.state} tone={orb.tone} size={orbSize} />
      {statusLabel(status)}
    </span>
  );
}

function errorClassLabel(errorClass: Order["errorClass"]): string | null {
  switch (errorClass) {
    case "transient":
      return "Temporário";
    case "permission":
      return "Permissão / setup";
    case "ambiguity":
      return "Ambiguidade";
    case "fatal":
      return "Falha";
    default:
      return null;
  }
}

export function OrderOutcomeHint({ order }: { order: Order }) {
  if (order.status === "rejected") {
    return (
      <div className="flex items-start gap-2.5 rounded-lg border border-danger/20 bg-danger/5 px-3.5 py-2.5">
        <StatusOrb state="error" tone="destructive" size={32} className="mt-0.5" />
        <p className="text-sm leading-relaxed text-fg/68">
          <span className="font-medium text-fg/82">Recusado</span>
          {" — "}
          {order.message?.trim() ||
            "nenhuma execução foi iniciada neste pedido."}
        </p>
      </div>
    );
  }

  if (order.status === "error" || order.status === "failed") {
    const classLabel = errorClassLabel(order.errorClass);
    return (
      <div className="flex items-start gap-2.5 rounded-lg border border-danger/20 bg-danger/5 px-3.5 py-2.5">
        <StatusOrb state="error" tone="destructive" size={32} className="mt-0.5" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm leading-relaxed text-fg/68">
            <span className="font-medium text-fg/82">Falhou</span>
            {classLabel ? (
              <span className="ml-1.5 rounded-full border border-danger/25 bg-danger/10 px-1.5 py-0.5 text-[10px] font-medium text-danger">
                {classLabel}
              </span>
            ) : null}
            {" — "}
            {order.message?.trim() || "algo deu errado na execução."}
          </p>
          {order.errorNextStep ? (
            <p className="text-xs leading-relaxed text-fg-muted">
              <span className="font-medium text-fg/70">Próximo passo:</span>{" "}
              {order.errorNextStep}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return null;
}


const KIND_CHIP: Record<ActivityKind, string> = {
  boot: "bg-fg/8 text-fg",
  thinking: "bg-fg-muted/14 text-fg",
  tool: "bg-fg/6 text-fg/70",
  writing: "bg-fg-muted/14 text-fg",
  waiting: "bg-fg/5 text-fg/55",
  user: "bg-warning/12 text-warning",
  error: "bg-danger/10 text-danger",
};

function offsetLabel(atIso: string, startedIso: string): string {
  const sec = Math.max(
    0,
    Math.floor((new Date(atIso).getTime() - new Date(startedIso).getTime()) / 1000),
  );
  return `+${formatElapsed(sec)}`;
}

const VISIBLE_ACTIVITY = 5;

export function AgentRunningPanel({ order }: { order: Order }) {
  const startedAt =
    order.executionStartedAt || order.updatedAt || order.createdAt;
  const progress = order.agentProgress ?? null;
  const hasLiveProgress = Boolean(progress?.phase);

  const [now, setNow] = useState(() => Date.now());
  const [activity, setActivity] = useState<ActivityEntry[]>(() =>
    appendActivity([], progress),
  );
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  // Novo pedido → log novo.
  useEffect(() => {
    setActivity(appendActivity([], order.agentProgress ?? null));
    setShowAll(false);
  }, [order.id]);

  // Acumula cada snapshot real vindo do polling da API.
  useEffect(() => {
    setActivity((log) => appendActivity(log, progress));
  }, [
    progress?.phase,
    progress?.detail,
    progress?.toolName,
    progress?.lastEventAt,
    progress?.eventCount,
  ]);

  const elapsed = Math.max(
    0,
    Math.floor((now - new Date(startedAt).getTime()) / 1000),
  );
  const silentSec = progress?.lastEventAt
    ? Math.max(
        0,
        Math.floor((now - new Date(progress.lastEventAt).getTime()) / 1000),
      )
    : null;

  const agentName = providerLabel(order.agentProvider);

  const health = assessRunHealth({
    elapsedSec: elapsed,
    silentSec,
    hasLiveProgress,
    providerName: agentName,
  });

  const mode: ThinkingMode = !hasLiveProgress
    ? health.tone === "critical"
      ? "critical"
      : "waiting"
    : health.tone === "critical"
      ? "critical"
      : health.tone === "stale"
        ? "stale"
        : "active";

  const kind = progress?.phase ? classifyActivity(progress) : null;

  const headline =
    mode === "waiting"
      ? `${agentName} está acordando`
      : mode === "stale"
        ? `${agentName} em silêncio`
        : mode === "critical"
          ? `${agentName} demorando muito`
          : kind === "writing"
            ? `${agentName} está escrevendo`
            : kind === "tool"
              ? `${agentName} está agindo`
              : kind === "user"
                ? `${agentName} precisa de você`
                : `${agentName} está pensando`;

  const continuing = Boolean(order.agentId);
  const continuity = continuing
    ? `Continuação da mesma sessão ${agentName}`
    : `Nova sessão ${agentName} neste pedido`;

  const alertClass =
    health.tone === "critical"
      ? "border-danger/25 bg-danger/6 text-danger"
      : health.tone === "stale"
        ? "border-warning/25 bg-warning/8 text-warning"
        : health.tone === "slow"
          ? "border-fg/20 bg-fg/6 text-fg"
          : "border-line bg-surface/60 text-fg-muted";

  const ordered = [...activity].reverse();
  const visible = showAll ? ordered : ordered.slice(0, VISIBLE_ACTIVITY);
  const hidden = ordered.length - visible.length;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="ui-card relative overflow-hidden px-4 py-5 sm:px-5"
    >
      {/* Header: orbe + o que o agente está fazendo + relógio */}
      <div className="flex items-start gap-4">
        <TetrisLoader
          className="shrink-0"
          columns={8}
          rows={14}
          cellSize={4}
          gap={1}
          speed={40}
          label="Agente em execução"
        />

        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-fg">
              {headline}
              <ThinkingDots className="ml-0.5" />
            </h3>
            {kind ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${KIND_CHIP[kind]}`}
              >
                {ACTIVITY_LABEL[kind]}
              </span>
            ) : null}
          </div>

          <p className="mt-1.5 text-[15px] leading-snug">
            {hasLiveProgress ? (
              <ThinkingText text={progress!.phase} />
            ) : (
              <span className="text-fg-muted">
                Aguardando o primeiro sinal do {agentName}
              </span>
            )}
          </p>

          {progress?.detail ? (
            <p
              key={progress.detail}
              className="think-log-in mt-1 line-clamp-2 break-all font-mono text-[11px] leading-relaxed text-fg/55"
              title={progress.detail}
            >
              {progress.detail}
            </p>
          ) : null}
          {progress?.toolName &&
          progress.toolName !== "claude-code" &&
          progress.toolName !== "cursor" &&
          progress.toolName !== "antigravity" &&
          progress.toolName !== "codex" ? (
            <p className="mt-1 font-mono text-[11px] text-fg/40">
              ferramenta · {progress.toolName}
            </p>
          ) : null}
        </div>

        <div className="shrink-0 text-right">
          <p className="font-mono text-lg font-medium tabular-nums tracking-tight text-fg">
            {formatElapsed(elapsed)}
          </p>
          <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-fg/45">
            decorrido
          </p>
          {silentSec !== null ? (
            <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-fg/45">
              <span
                aria-hidden
                className={`h-1.5 w-1.5 rounded-full ${
                  silentSec < 15
                    ? "bg-fg-muted"
                    : silentSec < 75
                      ? "bg-fg/40"
                      : "bg-warning"
                }`}
              />
              sinal {formatAgo(silentSec)}
            </p>
          ) : null}
        </div>
      </div>

      {/* Linha do tempo com os sinais reais recebidos do agente */}
      <div className="mt-5 rounded-lg border border-line bg-canvas px-3.5 py-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg/45">
            Atividade do agente
          </p>
          {typeof progress?.eventCount === "number" && progress.eventCount > 0 ? (
            <p className="font-mono text-[10px] tabular-nums text-fg/40">
              {progress.eventCount} sinais
            </p>
          ) : null}
        </div>

        {visible.length === 0 ? (
          <p className="flex items-center gap-2 py-1 text-xs text-fg-muted">
            <span aria-hidden className="relative flex h-2 w-2">
              <span className="run-pulse absolute inset-0 rounded-full bg-fg-muted/60" />
              <span className="relative h-2 w-2 rounded-full bg-fg/50" />
            </span>
            Nenhum sinal ainda — o processo foi iniciado e a tela atualiza assim
            que o agente emitir algo.
          </p>
        ) : (
          <ol className="relative space-y-2 border-l border-fg/15 pl-4">
            {visible.map((entry, i) => {
              const latest = i === 0;
              return (
                <li
                  key={entry.id}
                  className={`think-log-in relative ${latest ? "" : "opacity-70"}`}
                >
                  <span
                    aria-hidden
                    className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ring-2 ring-surface ${
                      latest
                        ? entry.kind === "error"
                          ? "bg-danger"
                          : entry.kind === "user"
                            ? "bg-warning"
                            : "bg-fg-muted"
                        : "bg-fg/30"
                    }`}
                  />
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-fg/40">
                      {offsetLabel(entry.at, startedAt)}
                    </span>
                    <span
                      className={`min-w-0 truncate text-xs ${
                        latest ? "font-medium text-fg" : "text-fg/65"
                      }`}
                      title={entry.detail ? `${entry.phase}\n${entry.detail}` : entry.phase}
                    >
                      {entry.phase}
                    </span>
                    <span
                      className={`ml-auto shrink-0 rounded-full px-1.5 py-px text-[9px] font-medium ${KIND_CHIP[entry.kind]}`}
                    >
                      {ACTIVITY_LABEL[entry.kind]}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {hidden > 0 || showAll ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-2 text-[11px] font-medium text-fg hover:underline"
          >
            {showAll ? "Mostrar menos" : `Ver mais ${hidden} etapas`}
          </button>
        ) : null}
      </div>

      <div className={`mt-3 rounded-xl border px-3 py-2.5 ${alertClass}`}>
        <p className="text-xs font-semibold tracking-tight text-inherit">
          {health.title}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed opacity-90">{health.body}</p>
      </div>

      {progress?.runUsage ? (
        <div className="mt-4 border-t border-fg/12 pt-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg/45">
            Uso por task (parcial)
          </p>
          <AgentUsagePanel usage={progress.runUsage} compact />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
        <span className={continuing ? "text-fg" : undefined}>
          {continuity}
        </span>
        <span aria-hidden>·</span>
        <span>Use Parar se quiser interromper</span>
      </div>
    </div>
  );
}
