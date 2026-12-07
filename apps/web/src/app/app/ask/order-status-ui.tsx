"use client";

import { useEffect, useState } from "react";
import type { AgentBackendId, Order } from "@/lib/api";
import { AgentUsagePanel } from "./agent-usage-ui";
import { statusLabel, statusTone } from "./ask-labels";
import {
  ACTIVITY_LABEL,
  appendActivity,
  classifyActivity,
  type ActivityEntry,
  type ActivityKind,
} from "./agent-activity";
import {
  ThinkingDots,
  ThinkingOrb,
  ThinkingText,
  type ThinkingMode,
} from "./thinking-orb";

const PROVIDER_LABEL: Record<AgentBackendId, string> = {
  cursor: "Cursor",
  antigravity: "Antigravity",
  "claude-code": "Claude Code",
  codex: "Codex",
};

function providerLabel(id: AgentBackendId | null | undefined): string {
  if (!id) return "Agente";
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


const KIND_CHIP: Record<ActivityKind, string> = {
  boot: "bg-[#111111]/08 text-[#111111]",
  thinking: "bg-[#8a8a84]/14 text-[#111111]",
  tool: "bg-[#111]/06 text-[#111]/70",
  writing: "bg-[#8a8a84]/14 text-[#111111]",
  waiting: "bg-[#111]/05 text-[#111]/55",
  user: "bg-[#9a6b16]/12 text-[#7a5512]",
  error: "bg-[#b42318]/10 text-[#8a1c14]",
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
      ? "border-[#b42318]/25 bg-[#b42318]/06 text-[#8a1c14]"
      : health.tone === "stale"
        ? "border-[#9a6b16]/25 bg-[#9a6b16]/08 text-[#7a5512]"
        : health.tone === "slow"
          ? "border-[#111111]/20 bg-[#111111]/06 text-[#111111]"
          : "border-[var(--line)] bg-white/60 text-[var(--muted)]";

  const ordered = [...activity].reverse();
  const visible = showAll ? ordered : ordered.slice(0, VISIBLE_ACTIVITY);
  const hidden = ordered.length - visible.length;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative overflow-hidden rounded-2xl border border-[#111111]/18 bg-[radial-gradient(120%_90%_at_0%_0%,#e8e7e2_0%,#faf9f6_38%,#f3f2ee_100%)] px-4 py-5 sm:px-5"
    >
      {/* Header: orbe + o que o agente está fazendo + relógio */}
      <div className="flex items-start gap-4">
        <ThinkingOrb mode={mode} pulseKey={progress?.eventCount ?? 0} />

        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-[var(--ink)]">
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
              <span className="text-[var(--muted)]">
                Aguardando o primeiro sinal do {agentName}
              </span>
            )}
          </p>

          {progress?.detail ? (
            <p
              key={progress.detail}
              className="think-log-in mt-1 line-clamp-2 break-all font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-[#111]/50"
              title={progress.detail}
            >
              {progress.detail}
            </p>
          ) : null}
          {progress?.toolName ? (
            <p className="mt-1 font-[family-name:var(--font-mono)] text-[11px] text-[#111]/40">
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
            <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#111]/45">
              <span
                aria-hidden
                className={`h-1.5 w-1.5 rounded-full ${
                  silentSec < 15
                    ? "bg-[#8a8a84]"
                    : silentSec < 75
                      ? "bg-[#111111]/40"
                      : "bg-[#9a6b16]"
                }`}
              />
              sinal {formatAgo(silentSec)}
            </p>
          ) : null}
        </div>
      </div>

      {/* Linha do tempo com os sinais reais recebidos do agente */}
      <div className="mt-5 rounded-xl border border-[#111111]/10 bg-white/55 px-3.5 py-3 backdrop-blur-sm">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/45">
            Atividade do agente
          </p>
          {typeof progress?.eventCount === "number" && progress.eventCount > 0 ? (
            <p className="font-[family-name:var(--font-mono)] text-[10px] tabular-nums text-[#111]/40">
              {progress.eventCount} sinais
            </p>
          ) : null}
        </div>

        {visible.length === 0 ? (
          <p className="flex items-center gap-2 py-1 text-xs text-[var(--muted)]">
            <span aria-hidden className="relative flex h-2 w-2">
              <span className="run-pulse absolute inset-0 rounded-full bg-[#8a8a84]/60" />
              <span className="relative h-2 w-2 rounded-full bg-[#111111]/50" />
            </span>
            Nenhum sinal ainda — o processo foi iniciado e a tela atualiza assim
            que o agente emitir algo.
          </p>
        ) : (
          <ol className="relative space-y-2 border-l border-[#111111]/15 pl-4">
            {visible.map((entry, i) => {
              const latest = i === 0;
              return (
                <li
                  key={entry.id}
                  className={`think-log-in relative ${latest ? "" : "opacity-70"}`}
                >
                  <span
                    aria-hidden
                    className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ring-2 ring-[#faf9f6] ${
                      latest
                        ? entry.kind === "error"
                          ? "bg-[#b42318]"
                          : entry.kind === "user"
                            ? "bg-[#9a6b16]"
                            : "bg-[#8a8a84]"
                        : "bg-[#111111]/30"
                    }`}
                  />
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 font-[family-name:var(--font-mono)] text-[10px] tabular-nums text-[#111]/40">
                      {offsetLabel(entry.at, startedAt)}
                    </span>
                    <span
                      className={`min-w-0 truncate text-xs ${
                        latest ? "font-medium text-[var(--ink)]" : "text-[#111]/65"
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
            className="mt-2 text-[11px] font-medium text-[#111111] hover:underline"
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
        <div className="mt-4 border-t border-[#111111]/12 pt-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111]/45">
            Uso por task (parcial)
          </p>
          <AgentUsagePanel usage={progress.runUsage} compact />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
        <span className={continuing ? "text-[#111111]" : undefined}>
          {continuity}
        </span>
        <span aria-hidden>·</span>
        <span>Use Parar se quiser interromper</span>
      </div>
    </div>
  );
}
