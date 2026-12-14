import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { BuildGoal, BuildStep } from "@/lib/api";

type NodeTone = "done" | "active" | "waiting" | "failed" | "pending";

function toneFor(step: BuildStep): NodeTone {
  switch (step.status) {
    case "done":
      return "done";
    case "running":
      return "active";
    case "needs_confirmation":
      return "waiting";
    case "failed":
      return "failed";
    default:
      return "pending";
  }
}

function toneStyles(tone: NodeTone): {
  border: string;
  fill: string;
  label: string;
  accent: string;
} {
  switch (tone) {
    case "done":
      return {
        border: "color-mix(in oklab, var(--success) 55%, transparent)",
        fill: "color-mix(in oklab, var(--success) 10%, var(--surface))",
        label: "feito",
        accent: "var(--success)",
      };
    case "active":
      return {
        border: "var(--accent)",
        fill: "color-mix(in oklab, var(--accent) 14%, var(--surface))",
        label: "rodando",
        accent: "var(--accent)",
      };
    case "waiting":
      return {
        border: "color-mix(in oklab, var(--warning) 70%, transparent)",
        fill: "color-mix(in oklab, var(--warning) 12%, var(--surface))",
        label: "input",
        accent: "var(--warning)",
      };
    case "failed":
      return {
        border: "color-mix(in oklab, var(--danger) 55%, transparent)",
        fill: "color-mix(in oklab, var(--danger) 10%, var(--surface))",
        label: "falhou",
        accent: "var(--danger)",
      };
    default:
      return {
        border: "var(--line)",
        fill: "var(--surface)",
        label: "pendente",
        accent: "var(--fg-muted)",
      };
  }
}

function liveMessage(goal: BuildGoal): string {
  const running = goal.steps.find((s) => s.status === "running");
  if (running) return `Etapa “${running.title}” em execução…`;
  const waiting = goal.steps.find((s) => s.status === "needs_confirmation");
  if (waiting) {
    return `Etapa “${waiting.title}” precisa de você — responda no campo abaixo.`;
  }
  const failed = goal.steps.find((s) => s.status === "failed");
  if (failed) return `Etapa “${failed.title}” falhou.`;
  if (goal.status === "completed") return "Workflow concluído.";
  if (goal.status === "awaiting_plan_confirmation") {
    return "Plano pronto — confirme à direita para iniciar o workflow.";
  }
  return "Aguardando próxima etapa…";
}

function shortTitle(title: string, max = 18): string {
  const t = title.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

export function BuildStageWorkflow({
  goal,
  onOpenOrder,
}: {
  goal: BuildGoal;
  busy?: boolean;
  onAnswerAsk?: (
    orderId: string,
    answers: Array<{ itemId: string; value: string }>,
  ) => void;
  onOpenOrder: (orderId: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const steps = goal.steps;
  const focusStep = useMemo(() => {
    return (
      steps.find((s) => s.status === "needs_confirmation") ??
      steps.find((s) => s.status === "running") ??
      steps.find((s) => s.status === "failed") ??
      steps.find((s) => s.status === "pending") ??
      steps.at(-1) ??
      null
    );
  }, [steps]);

  const message = liveMessage(goal);
  const doneCount = steps.filter((s) => s.status === "done").length;
  const waitingCount = steps.filter(
    (s) => s.status === "needs_confirmation",
  ).length;
  const errorCount = steps.filter((s) => s.status === "failed").length;

  const nodeW = 100;
  const gap = 22;
  const padX = 16;
  const midY = 72;
  const height = 148;
  const width = Math.max(
    padX * 2 + steps.length * nodeW + Math.max(0, steps.length - 1) * gap,
    480,
  );

  return (
    <div className="w-full overflow-hidden rounded-[14px] border border-line bg-[#090909] text-white dark:bg-[#090909]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-[18px] py-[11px]">
        <div className="flex items-center gap-[7px]">
          <motion.span
            className="inline-block h-[6px] w-[6px] rounded-full bg-success"
            animate={reduceMotion ? undefined : { opacity: [1, 0.2, 1] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          />
          <span className="font-mono text-[10px] tracking-[0.1em] text-white/30">
            AGENT PIPELINE ·{" "}
            {goal.status === "awaiting_plan_confirmation"
              ? "READY"
              : goal.status === "active"
                ? "LIVE"
                : goal.status.toUpperCase()}
          </span>
        </div>
        <span className="font-mono text-[10px] text-white/[0.18]">
          {steps.length} etapas · {errorCount} erros
          {waitingCount > 0 ? ` · ${waitingCount} input` : ""}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          width={Math.max(width, 720)}
          height={height}
          viewBox={`0 0 ${Math.max(width, 720)} ${height}`}
          className="block min-w-full"
          role="img"
          aria-label="Workflow das etapas"
        >
          <defs>
            <marker
              id="pipeline-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path
                d="M2 1.5L7.5 5L2 8.5"
                fill="none"
                stroke="rgba(13,116,206,0.45)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          </defs>

          {steps.map((step, i) => {
            if (i >= steps.length - 1) return null;
            const x1 = padX + nodeW + i * (nodeW + gap);
            const x2 = padX + (i + 1) * (nodeW + gap);
            const path = `M${x1},${midY} L${x2},${midY}`;
            const activeEdge =
              toneFor(step) === "done" || toneFor(step) === "active";
            return (
              <g key={`edge-${step.id}`}>
                <path
                  d={path}
                  fill="none"
                  stroke={
                    activeEdge
                      ? "rgba(13,116,206,0.35)"
                      : "rgba(255,255,255,0.08)"
                  }
                  strokeWidth="1.5"
                  strokeDasharray="3 5"
                  markerEnd="url(#pipeline-arrow)"
                />
                {activeEdge && !reduceMotion ? (
                  <>
                    <circle r={2.2} fill="#0d74ce" opacity={1}>
                      <animateMotion
                        dur="1.05s"
                        repeatCount="indefinite"
                        path={path}
                      />
                    </circle>
                    <circle r={1.5} fill="#0d74ce" opacity={0.55}>
                      <animateMotion
                        dur="1.05s"
                        begin="0.35s"
                        repeatCount="indefinite"
                        path={path}
                      />
                    </circle>
                  </>
                ) : null}
              </g>
            );
          })}

          {steps.map((step, i) => {
            const x = padX + i * (nodeW + gap);
            const tone = toneFor(step);
            const styles = toneStyles(tone);
            const focused = focusStep?.id === step.id;
            const isHub = focused && (tone === "active" || tone === "waiting");
            const boxH = isHub ? 62 : 40;
            const boxY = isHub ? midY - 31 : midY - 20;

            return (
              <g key={step.id}>
                <rect
                  x={x}
                  y={boxY}
                  width={nodeW}
                  height={boxH}
                  rx={isHub ? 10 : 8}
                  fill={isHub ? "#050D1C" : styles.fill}
                  stroke={isHub ? "#0d74ce" : focused ? "var(--accent)" : styles.border}
                  strokeWidth={isHub || focused ? 1.2 : 0.6}
                />
                {isHub ? (
                  <rect
                    x={x + 12}
                    y={boxY + 0.5}
                    width={nodeW - 24}
                    height={1}
                    rx={0.5}
                    fill="rgba(112,184,255,0.45)"
                  />
                ) : null}
                <text
                  x={x + nodeW / 2}
                  y={boxY + (isHub ? 20 : 15)}
                  textAnchor="middle"
                  fontSize={8.5}
                  fill={isHub ? "rgba(112,184,255,0.7)" : "rgba(255,255,255,0.28)"}
                  style={{ letterSpacing: "0.07em" }}
                >
                  {`STEP ${String(step.index).padStart(2, "0")}`}
                </text>
                <text
                  x={x + nodeW / 2}
                  y={boxY + (isHub ? 36 : 30)}
                  textAnchor="middle"
                  fontSize={isHub ? 12 : 11}
                  fill="rgba(255,255,255,0.88)"
                  fontWeight={isHub ? 500 : 400}
                >
                  {shortTitle(step.title, isHub ? 11 : 12)}
                </text>
                {tone === "active" && !reduceMotion ? (
                  <>
                    <circle
                      cx={x + nodeW / 2 - 7}
                      cy={boxY + boxH - 12}
                      r={2.2}
                      fill="#0d74ce"
                    >
                      <animate
                        attributeName="opacity"
                        values="0.2;1;0.2"
                        dur="1.2s"
                        begin="0s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    <circle
                      cx={x + nodeW / 2}
                      cy={boxY + boxH - 12}
                      r={2.2}
                      fill="#0d74ce"
                    >
                      <animate
                        attributeName="opacity"
                        values="0.2;1;0.2"
                        dur="1.2s"
                        begin="0.4s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    <circle
                      cx={x + nodeW / 2 + 7}
                      cy={boxY + boxH - 12}
                      r={2.2}
                      fill="#0d74ce"
                    >
                      <animate
                        attributeName="opacity"
                        values="0.2;1;0.2"
                        dur="1.2s"
                        begin="0.8s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  </>
                ) : null}
                {tone === "waiting" ? (
                  <circle
                    cx={x + nodeW - 11}
                    cy={boxY + 11}
                    r={2.8}
                    fill="#f59e0b"
                  >
                    {!reduceMotion ? (
                      <animate
                        attributeName="opacity"
                        values="0.35;1;0.35"
                        dur="1.8s"
                        repeatCount="indefinite"
                      />
                    ) : null}
                  </circle>
                ) : null}
                {tone === "done" ? (
                  <circle
                    cx={x + nodeW - 11}
                    cy={boxY + 11}
                    r={2.8}
                    fill="#22c55e"
                    opacity={0.95}
                  />
                ) : null}
                {tone === "failed" ? (
                  <circle
                    cx={x + nodeW - 11}
                    cy={boxY + 11}
                    r={2.8}
                    fill="#ef4444"
                    opacity={0.95}
                  />
                ) : null}
                <text
                  x={x + nodeW / 2}
                  y={boxY + boxH + 14}
                  textAnchor="middle"
                  fontSize={8}
                  fill="rgba(255,255,255,0.18)"
                  fontFamily="monospace"
                >
                  {styles.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="h-[48px] border-t border-white/[0.06] px-[18px] py-[9px]">
        <div className="flex h-full items-start gap-2">
          <span className="shrink-0 font-mono text-[13px] leading-[1.5] text-[#0d74ce]/55">
            ›
          </span>
          <div className="relative h-full flex-1 overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key={message}
                initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
                transition={{ duration: 0.25 }}
                className="absolute inset-0 font-mono text-[11px] leading-[1.55] text-white/[0.42]"
              >
                {message}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-[22px] border-t border-white/[0.06] px-[18px] py-[10px]">
        <div>
          <div className="mb-[3px] text-[9px] tracking-[0.09em] text-white/20">
            ETAPAS
          </div>
          <div className="font-mono text-[16px] text-white/[0.72]">
            {doneCount}/{steps.length}
          </div>
        </div>
        <div>
          <div className="mb-[3px] text-[9px] tracking-[0.09em] text-white/20">
            INPUT
          </div>
          <div className="font-mono text-[16px] text-white/[0.72]">
            {waitingCount}
          </div>
        </div>
        <div className="ml-auto text-right">
          <div className="mb-[3px] text-[9px] tracking-[0.09em] text-white/[0.18]">
            FOCO
          </div>
          <div className="font-mono text-[10px] text-[#0d74ce]/55">
            {focusStep ? shortTitle(focusStep.title, 22) : "—"}
          </div>
        </div>
      </div>

      {focusStep?.status === "needs_confirmation" &&
      focusStep.orderIds.at(-1) ? (
        <div className="border-t border-white/[0.06] px-4 py-3">
          <p className="text-[13px] text-white/45">
            Responda no campo de mensagem abaixo para esta etapa avançar.
          </p>
          <button
            type="button"
            className="ui-btn ui-btn-ghost ui-btn-sm mt-2"
            onClick={() => onOpenOrder(focusStep.orderIds.at(-1)!)}
          >
            Ver solicitação
          </button>
        </div>
      ) : null}
    </div>
  );
}
