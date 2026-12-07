"use client";

import { useId } from "react";

/**
 * Orbe "pensando": constelação de nós ligados a um núcleo, com sinapses
 * fluindo. Reage ao estado REAL do agente:
 * - `pulseKey` muda a cada novo evento do agente → dispara um anel de onda;
 * - `mode` desacelera/recolore quando o agente está sem sinal.
 */
export type ThinkingMode = "waiting" | "active" | "stale" | "critical";

const PALETTE: Record<ThinkingMode, { core: string; glow: string; line: string }> = {
  waiting: { core: "#111111", glow: "#8a8a84", line: "#111111" },
  active: { core: "#111111", glow: "#8a8a84", line: "#3a3a37" },
  stale: { core: "#9a6b16", glow: "#e2b65c", line: "#9a6b16" },
  critical: { core: "#b42318", glow: "#f08a7e", line: "#b42318" },
};

// Nós em dois anéis (ângulo em graus, raio).
const RING_A = [0, 72, 144, 216, 288].map((deg) => polar(deg, 34));
const RING_B = [36, 156, 276].map((deg) => polar(deg, 44));

function polar(deg: number, r: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: 50 + r * Math.cos(rad), y: 50 + r * Math.sin(rad) };
}

export function ThinkingOrb({
  mode,
  pulseKey,
  size = 72,
}: {
  mode: ThinkingMode;
  pulseKey: number;
  size?: number;
}) {
  const c = PALETTE[mode];
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const coreId = `think-core-${uid}`;
  const haloId = `think-halo-${uid}`;

  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className="think-orb shrink-0 overflow-visible"
      data-mode={mode}
    >
      <defs>
        <radialGradient id={coreId} cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="35%" stopColor={c.glow} />
          <stop offset="100%" stopColor={c.core} />
        </radialGradient>
        <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={c.glow} stopOpacity="0.32" />
          <stop offset="100%" stopColor={c.glow} stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="50" cy="50" r="48" fill={`url(#${haloId})`} />

      {/* Onda disparada a cada evento real do agente */}
      {pulseKey > 0 ? (
        <circle
          key={pulseKey}
          className="think-burst"
          cx="50"
          cy="50"
          r="36"
          fill="none"
          stroke={c.glow}
          strokeWidth="1.5"
        />
      ) : null}

      <g className="think-ring-b">
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke={c.line}
          strokeOpacity="0.14"
          strokeDasharray="1 5"
        />
        {RING_B.map((p, i) => (
          <g key={`b${i}`}>
            <line
              className="think-synapse"
              x1="50"
              y1="50"
              x2={p.x}
              y2={p.y}
              stroke={c.line}
              strokeOpacity="0.35"
              strokeWidth="0.8"
              strokeLinecap="round"
              style={{ animationDelay: `${i * -0.4}s` }}
            />
            <circle
              className="think-node"
              cx={p.x}
              cy={p.y}
              r="2.2"
              fill={c.glow}
              style={{ animationDelay: `${i * 0.5}s` }}
            />
          </g>
        ))}
      </g>

      <g className="think-ring-a">
        {RING_A.map((p, i) => {
          const next = RING_A[(i + 1) % RING_A.length];
          return (
            <g key={`a${i}`}>
              <line
                x1={p.x}
                y1={p.y}
                x2={next.x}
                y2={next.y}
                stroke={c.line}
                strokeOpacity="0.16"
                strokeWidth="0.7"
              />
              <line
                className="think-synapse"
                x1="50"
                y1="50"
                x2={p.x}
                y2={p.y}
                stroke={c.line}
                strokeOpacity="0.55"
                strokeWidth="1"
                strokeLinecap="round"
                style={{ animationDelay: `${i * -0.26}s` }}
              />
              <circle
                className="think-node"
                cx={p.x}
                cy={p.y}
                r="3"
                fill={c.core}
                style={{ animationDelay: `${i * 0.35}s` }}
              />
            </g>
          );
        })}
      </g>

      <circle
        className="think-core"
        cx="50"
        cy="50"
        r="13"
        fill={`url(#${coreId})`}
      />
    </svg>
  );
}

/** Texto com entrada desfocada + brilho varrendo (estilo "pensando"). */
export function ThinkingText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    // `key` no texto reinicia a animação de entrada quando a fase muda.
    <span key={text} className={`think-shimmer think-text-in ${className ?? ""}`}>
      {text}
    </span>
  );
}

export function ThinkingDots({ className }: { className?: string }) {
  return (
    <span aria-hidden className={`think-dots ${className ?? ""}`}>
      <span>.</span>
      <span>.</span>
      <span>.</span>
    </span>
  );
}
