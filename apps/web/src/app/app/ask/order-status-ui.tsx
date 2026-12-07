"use client";

import { useEffect, useState } from "react";
import type { AgentBackendId, Order } from "@/lib/api";
import { AgentUsagePanel } from "./agent-usage-ui";
import { statusLabel, statusTone } from "./ask-labels";

const PROVIDER_LABEL: Record<AgentBackendId, string> = {
  cursor: "Cursor",
  stub: "Stub",
  antigravity: "Antigravity",
  "claude-code": "Claude Code",
  codex: "Codex",
};

function providerLabel(id: AgentBackendId | null | undefined): string {
  if (!id) return "Agente";
  return PROVIDER_LABEL[id] ?? id;
}

const RUNNING_PHASES = [
  "Lendo o repositório e o pedido…",
  "Planejando e aplicando mudanças…",
  "Revisando o resultado antes de devolver…",
  "Ainda trabalhando — pedidos longos são normais…",
] as const;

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
      title: "Sem novos sinais do agente",
      body: `Última atividade ${formatAgo(silent)}. Pedidos longos ou saída só no fim (JSON) são normais — use Parar se quiser interromper.`,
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

function DoneIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
    </svg>
  );
}

function RejectedIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <path d="M3.5 3.5 8.5 8.5M8.5 3.5 3.5 8.5" />
    </svg>
  );
}

export function StatusPill({
  status,
  size = "sm",
}: {
  status: Order["status"];
  size?: "sm" | "md";
}) {
  const icon =
    status === "done" ? (
      <DoneIcon className="h-2.5 w-2.5 shrink-0 opacity-90" />
    ) : status === "rejected" ? (
      <RejectedIcon className="h-2.5 w-2.5 shrink-0 opacity-85" />
    ) : null;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium ${statusTone(status)} ${
        size === "md" ? "px-2.5 py-0.5 text-xs" : "px-2 py-0.5 text-[10px]"
      }`}
    >
      {icon}
      {statusLabel(status)}
    </span>
  );
}

export function OrderOutcomeHint({ order }: { order: Order }) {
  if (order.status === "rejected") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-[#8a1c14]/12 bg-[#8a1c14]/04 px-3.5 py-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#8a1c14]/10 text-[#8a1c14]"
        >
          <RejectedIcon className="h-3 w-3" />
        </span>
        <p className="text-sm leading-relaxed text-[#111]/68">
          <span className="font-medium text-[#111]/82">Recusado</span>
          {" — "}
          {order.message?.trim() ||
            "nenhuma execução foi iniciada neste pedido."}
        </p>
      </div>
    );
  }

  return null;
}

export function AgentRunningPanel({ order }: { order: Order }) {
  const startedAt =
    order.executionStartedAt || order.updatedAt || order.createdAt;
  const progress = order.agentProgress ?? null;
  const hasLiveProgress = Boolean(progress?.phase);

  const [now, setNow] = useState(() => Date.now());
  const [phaseIndex, setPhaseIndex] = useState(0);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (hasLiveProgress) return;
    const rotate = window.setInterval(() => {
      setPhaseIndex((prev) => (prev + 1) % RUNNING_PHASES.length);
    }, 4500);
    return () => window.clearInterval(rotate);
  }, [hasLiveProgress]);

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

  const phaseText = hasLiveProgress
    ? progress!.phase
    : RUNNING_PHASES[phaseIndex];

  const continuing = Boolean(order.agentId);
  const continuity = continuing
    ? `Continuação da mesma sessão ${agentName}`
    : `Nova sessão ${agentName} neste pedido`;

  const alertClass =
    health.tone === "critical"
      ? "border-[#b42318]/25 bg-[#b42318]/06 text-[#8a1c14]"
      : health.tone === "stale"
        ? "border-[#9a6b16]/25 bg-[#9a6b16]/08 text-[#7a5512]"
        : health.tone === "slow"
          ? "border-[#0b6f66]/20 bg-[#0b6f66]/06 text-[#0b6f66]"
          : "border-[var(--line)] bg-white/70 text-[var(--muted)]";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="overflow-hidden rounded-2xl border border-[#0b6f66]/18 bg-[linear-gradient(180deg,#f7fffd_0%,#f3f2ee_100%)] px-4 py-5 sm:px-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="relative flex h-2.5 w-2.5 shrink-0"
            >
              <span className="run-pulse absolute inset-0 rounded-full bg-[#1ad4c5]/55" />
              <span className="relative h-2.5 w-2.5 rounded-full bg-[#0b6f66]" />
            </span>
            <h3 className="text-sm font-semibold tracking-tight text-[var(--ink)]">
              {agentName} em execução
            </h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">
            {phaseText}
          </p>
          {progress?.toolName ? (
            <p className="mt-1 font-[family-name:var(--font-mono)] text-[11px] text-[#111]/45">
              {progress.toolName}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-[family-name:var(--font-mono)] text-lg font-medium tabular-nums tracking-tight text-[var(--ink)]">
            {formatElapsed(elapsed)}
          </p>
          <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#111]/45">
            decorrido
          </p>
          {silentSec !== null ? (
            <p className="mt-1 text-[10px] text-[#111]/45">
              sinal {formatAgo(silentSec)}
            </p>
          ) : null}
        </div>
      </div>

      <div
        aria-hidden
        className="mt-4 h-1 overflow-hidden rounded-full bg-[#0b6f66]/12"
      >
        <div className="run-bar h-full w-1/3 rounded-full bg-[#1ad4c5]" />
      </div>

      <div className={`mt-4 rounded-xl border px-3 py-2.5 ${alertClass}`}>
        <p className="text-xs font-semibold tracking-tight text-inherit">
          {health.title}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed opacity-90">{health.body}</p>
      </div>

      {progress?.runUsage ? (
        <div className="mt-4 border-t border-[#0b6f66]/12 pt-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/45">
            Uso por task (parcial)
          </p>
          <AgentUsagePanel usage={progress.runUsage} compact />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
        <span className={continuing ? "text-[#0b6f66]" : undefined}>
          {continuity}
        </span>
        <span aria-hidden>·</span>
        <span>Use Parar se quiser interromper</span>
        {typeof progress?.eventCount === "number" && progress.eventCount > 0 ? (
          <>
            <span aria-hidden>·</span>
            <span>{progress.eventCount} sinais</span>
          </>
        ) : null}
      </div>
    </div>
  );
}