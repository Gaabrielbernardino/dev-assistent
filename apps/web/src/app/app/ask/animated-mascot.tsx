"use client";

import {
  MASCOT_BASE_COLOR,
  MASCOT_BODY_PATH,
  MASCOT_EYE_PATHS,
  MASCOT_GLINT,
  MASCOT_RIMS,
  MASCOT_VIEWBOX,
  MASCOT_VISOR,
} from "./mascot-geometry";

export type MascotMood =
  | "idle"
  | "listening"
  | "working"
  | "attention"
  | "error"
  | "done";

const V = MASCOT_VISOR;
const G = MASCOT_GLINT;
const visorTransform = `rotate(${V.rotate} ${V.cx} ${V.cy})`;

/** Mascote vetorial rastreado da figura 3D de referência; classes mantêm as animações em globals.css. */
export function AnimatedMascot({
  mood,
  className = "",
}: {
  mood: MascotMood;
  className?: string;
}) {
  return (
    <svg
      viewBox={MASCOT_VIEWBOX}
      className={`mascot mascot--${mood} ${className}`}
      role="img"
      aria-label={`Assistente: ${mood}`}
    >
      <defs>
        <radialGradient id="m-visor" cx="45%" cy="40%" r="70%">
          <stop offset="0" stopColor="#262626" />
          <stop offset="1" stopColor="#0c0c0c" />
        </radialGradient>
        <radialGradient id="m-shadow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#000" stopOpacity="0.34" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="m-glint"
          gradientUnits="userSpaceOnUse"
          x1={G.x1}
          y1={G.y1}
          x2={G.x2}
          y2={G.y2}
        >
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="0.8" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        {MASCOT_RIMS.map((rim, i) => (
          <linearGradient
            key={i}
            id={`m-rim-${i}`}
            gradientUnits="userSpaceOnUse"
            x1={rim.x1}
            y1={rim.y1}
            x2={rim.x2}
            y2={rim.y2}
          >
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.35" stopColor="#fff" stopOpacity="0.9" />
            <stop offset="0.8" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        ))}
        <filter id="m-soft" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <clipPath id="m-body-clip">
          <path d={MASCOT_BODY_PATH} />
        </clipPath>
        <clipPath id="m-visor-clip">
          <ellipse
            cx={V.cx}
            cy={V.cy}
            rx={V.rx - 6}
            ry={V.ry - 6}
            transform={visorTransform}
          />
        </clipPath>
      </defs>

      <ellipse
        className="mascot-shadow"
        cx="520"
        cy="744"
        rx="205"
        ry="18"
        fill="url(#m-shadow)"
      />

      <g className="mascot-rig">
        <path d={MASCOT_BODY_PATH} fill={MASCOT_BASE_COLOR} />

        {/* Brilho em arco: topo da cabeça até o lado direito, recortado pelo corpo */}
        <g clipPath="url(#m-body-clip)" filter="url(#m-soft)">
          <path
            d={G.d}
            fill="none"
            stroke="url(#m-glint)"
            strokeWidth={G.width}
            strokeLinecap="round"
            opacity={G.opacity}
          />
          {MASCOT_RIMS.map(
            (rim, i) =>
              !rim.overVisor && (
                <path
                  key={i}
                  d={rim.d}
                  fill="none"
                  stroke={`url(#m-rim-${i})`}
                  strokeWidth={rim.width}
                  strokeLinecap="round"
                  opacity={rim.opacity}
                />
              ),
          )}
        </g>

        {/* Face: visor entalhado + olhos */}
        <g className="mascot-face">
          <ellipse
            cx={V.cx}
            cy={V.cy}
            rx={V.rx + 2}
            ry={V.ry + 2}
            transform={visorTransform}
            fill="#1a1a1a"
            stroke="#4a4a4a"
            strokeOpacity="0.55"
            strokeWidth="3"
          />
          <ellipse
            className="mascot-visor"
            cx={V.cx}
            cy={V.cy}
            rx={V.rx - 4}
            ry={V.ry - 4}
            transform={visorTransform}
            fill="url(#m-visor)"
          />
          {MASCOT_RIMS.map(
            (rim, i) =>
              rim.overVisor && (
                <path
                  key={i}
                  d={rim.d}
                  fill="none"
                  stroke={`url(#m-rim-${i})`}
                  strokeWidth={rim.width}
                  strokeLinecap="round"
                  opacity={rim.opacity}
                  filter="url(#m-soft)"
                />
              ),
          )}
          <ellipse
            cx={V.cx - 30}
            cy={V.cy - 52}
            rx="86"
            ry="22"
            transform={visorTransform}
            fill="#fff"
            opacity="0.05"
          />

          <g className="mascot-eyes" clipPath="url(#m-visor-clip)">
            <path
              className="mascot-eye mascot-eye-l"
              d={MASCOT_EYE_PATHS[0]}
              fill="#f6f6f6"
            />
            <path
              className="mascot-eye mascot-eye-r"
              d={MASCOT_EYE_PATHS[1]}
              fill="#f6f6f6"
            />
          </g>
        </g>

        <g className="mascot-badge" aria-hidden>
          <circle cx="712" cy="290" r="28" />
          <text x="712" y="300" textAnchor="middle">
            {mood === "error" ? "!" : mood === "attention" ? "?" : "✓"}
          </text>
        </g>
      </g>
    </svg>
  );
}
