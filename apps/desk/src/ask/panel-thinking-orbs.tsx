import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  Swarm,
  STRIDE,
  pointsFor,
  type OrbState,
} from "./thinking-orbs-math";

export type ThinkingOrbsState = OrbState;
export type ThinkingOrbsFinish = "dots" | "links" | "halftone" | "trails" | "glyphs";
export type ThinkingOrbsTone =
  | "auto"
  | "current"
  | "info"
  | "success"
  | "warning"
  | "destructive";

const TONE_OF_STATE: Partial<Record<OrbState, string>> = {
  done: "var(--success)",
  error: "var(--danger)",
  waiting: "var(--warning)",
};

const toneColour = (tone: ThinkingOrbsTone, state: OrbState) =>
  tone === "current"
    ? "currentColor"
    : tone === "auto"
      ? (TONE_OF_STATE[state] ?? "currentColor")
      : tone === "info"
        ? "var(--accent)"
        : tone === "destructive"
          ? "var(--danger)"
          : `var(--${tone})`;

export const ORB_STATE_LABEL: Record<OrbState, string> = {
  idle: "Pronto",
  thinking: "Pensando",
  searching: "Buscando",
  reading: "Lendo",
  writing: "Escrevendo",
  solving: "Resolvendo",
  listening: "Ouvindo",
  waiting: "Aguardando você",
  done: "Concluído",
  error: "Algo deu errado",
};

type Tick = (seconds: number) => void;
const ticks = new Set<Tick>();
let frame = 0;

function run(milliseconds: number) {
  frame = requestAnimationFrame(run);
  for (const tick of ticks) tick(milliseconds / 1000);
}

function join(tick: Tick) {
  ticks.add(tick);
  if (ticks.size === 1) frame = requestAnimationFrame(run);
  return () => {
    ticks.delete(tick);
    if (ticks.size === 0) cancelAnimationFrame(frame);
  };
}

function useClock(
  canvas: { current: HTMLCanvasElement | null },
  draw: Tick,
  changed: unknown,
) {
  const latest = useRef(draw);
  latest.current = draw;
  const [still, setStill] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setStill(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  useEffect(() => {
    const node = canvas.current;
    if (!node || still) return;
    let leave: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      leave?.();
      leave = entry?.isIntersecting
        ? join((seconds) => latest.current(seconds))
        : undefined;
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      leave?.();
    };
  }, [canvas, still]);
  useEffect(() => {
    if (!still) return;
    latest.current(performance.now() / 1000);
    const observer = new MutationObserver(() =>
      latest.current(performance.now() / 1000),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
    return () => observer.disconnect();
  }, [still, changed]);
  return still;
}

function contextOf(node: HTMLCanvasElement, width: number, height: number) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (node.width !== w || node.height !== h) {
    node.width = w;
    node.height = h;
  }
  const context = node.getContext("2d");
  if (!context) return null;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return context;
}

const screen = new Float32Array(48 * 48);
const TAIL = 12;
const TAIL_EVERY = 1 / 26;
const GLYPHS = ["\u00b7", ":", "+", "=", "x", "*", "%", "#", "@"];

interface Trail {
  places: Float32Array;
  newest: number;
  filled: number;
  at: number;
}

const makeTrail = (count: number): Trail => ({
  places: new Float32Array(count * 3 * TAIL),
  newest: 0,
  filled: 0,
  at: -1,
});

function remember(
  trail: Trail,
  points: Float32Array,
  count: number,
  now: number,
) {
  if (now - trail.at < TAIL_EVERY && trail.filled > 0) return;
  trail.at = now;
  trail.newest = (trail.newest + 1) % TAIL;
  trail.filled = Math.min(TAIL, trail.filled + 1);
  const base = trail.newest * count * 3;
  for (let index = 0; index < count; index += 1) {
    trail.places[base + index * 3] = points[index * STRIDE]!;
    trail.places[base + index * 3 + 1] = points[index * STRIDE + 1]!;
    trail.places[base + index * 3 + 2] = points[index * STRIDE + 2]!;
  }
}

interface Paint {
  context: CanvasRenderingContext2D;
  points: Float32Array;
  count: number;
  cx: number;
  cy: number;
  reach: number;
  size: number;
  finish: ThinkingOrbsFinish;
  colour: string;
  strength?: number;
  past?: Trail;
  lean?: { x: number; y: number; by: number };
}

function paint({
  context,
  points,
  count,
  cx,
  cy,
  reach,
  size,
  finish,
  colour,
  strength = 1,
  lean,
  past,
}: Paint) {
  context.fillStyle = colour;
  context.strokeStyle = colour;
  const radius = 0.42 + size * 0.0112;
  const lift = size >= 48 ? 1 : 0.62 + (Math.max(16, size) - 16) * (0.38 / 32);

  const px = (index: number) => {
    const at = index * STRIDE;
    const z = points[at + 2]!;
    const near = 1 / (1 - z * 0.16);
    let x = points[at]! * reach * near;
    let y = points[at + 1]! * reach * near;
    if (lean && lean.by > 0.01) {
      const dx = x - lean.x;
      const dy = y - lean.y;
      const distance = Math.hypot(dx, dy) || 1;
      const push =
        Math.exp(-((distance / (reach * 0.42)) ** 2)) * reach * 0.24 * lean.by;
      x += (dx / distance) * push;
      y += (dy / distance) * push;
    }
    return { x, y, z, ink: points[at + 3]! ** lift, size: points[at + 4]! };
  };
  const depthOf = (z: number) => Math.min(1, Math.max(0, (z + 1) / 2));

  if (finish === "halftone" || finish === "glyphs") {
    const typed = finish === "glyphs";
    const cells = typed
      ? Math.min(34, Math.max(7, Math.round(5 + size / 7.6)))
      : Math.min(48, Math.max(9, Math.round(7 + size / 5.2)));
    const span = reach * 2.3;
    const cell = span / cells;
    screen.fill(0);
    const each = (cells * cells) / (count * 0.95);
    for (let index = 0; index < count; index += 1) {
      const p = px(index);
      const gx = (p.x + span / 2) / cell - 0.5;
      const gy = (p.y + span / 2) / cell - 0.5;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const value =
        p.ink * (0.15 + 0.85 * depthOf(p.z)) * p.size * Math.max(0.9, each * 0.8);
      for (let oy = 0; oy < 2; oy += 1) {
        for (let ox = 0; ox < 2; ox += 1) {
          const x = ix + ox;
          const y = iy + oy;
          if (x < 0 || y < 0 || x >= cells || y >= cells) continue;
          const share =
            (ox ? gx - ix : 1 - gx + ix) * (oy ? gy - iy : 1 - gy + iy);
          screen[y * cells + x]! += value * share;
        }
      }
    }
    if (typed) {
      context.font = `600 ${cell * 1.18}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      for (let y = 0; y < cells; y += 1) {
        for (let x = 0; x < cells; x += 1) {
          const value = screen[y * cells + x]!;
          if (value < 0.06) continue;
          const weight = Math.min(1, value);
          const glyph =
            GLYPHS[Math.min(GLYPHS.length - 1, Math.floor(weight * GLYPHS.length))]!;
          context.globalAlpha = strength * (0.28 + 0.72 * weight);
          context.fillText(
            glyph,
            cx - span / 2 + (x + 0.5) * cell,
            cy - span / 2 + (y + 0.5) * cell,
          );
        }
      }
      context.globalAlpha = 1;
      return;
    }
    context.globalAlpha = strength;
    context.beginPath();
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        const value = screen[y * cells + x]!;
        if (value < 0.05) continue;
        const r = cell * 0.56 * Math.sqrt(Math.min(1, value));
        const dx =
          cx - span / 2 + (x + 0.5 + (y % 2 ? 0.25 : -0.25)) * cell;
        const dy = cy - span / 2 + (y + 0.5) * cell;
        context.moveTo(dx + r, dy);
        context.arc(dx, dy, r, 0, Math.PI * 2);
      }
    }
    context.fill();
    context.globalAlpha = 1;
    return;
  }

  if (finish === "trails" && past && past.filled > 1) {
    context.lineCap = "round";
    for (let index = 0; index < count; index += 1) {
      const ink = points[index * STRIDE + 3]! ** lift;
      if (ink < 0.05) continue;
      const depth = depthOf(points[index * STRIDE + 2]!);
      let x0 = 0;
      let y0 = 0;
      for (let back = 0; back < past.filled; back += 1) {
        const at =
          ((past.newest - back + TAIL) % TAIL) * count * 3 + index * 3;
        const z = past.places[at + 2]!;
        const near = 1 / (1 - z * 0.16);
        const x = cx + past.places[at]! * reach * near;
        const y = cy + past.places[at + 1]! * reach * near;
        if (back > 0) {
          const fade = 1 - back / TAIL;
          context.globalAlpha =
            strength * Math.min(1, ink * (0.2 + 0.8 * depth)) * fade * 0.7;
          context.lineWidth =
            radius * 1.5 * (0.35 + 0.65 * fade) * points[index * STRIDE + 4]!;
          context.beginPath();
          context.moveTo(x0, y0);
          context.lineTo(x, y);
          context.stroke();
        }
        x0 = x;
        y0 = y;
      }
    }
  }

  if (finish === "links") {
    const limit = reach * 0.3;
    context.lineWidth = Math.max(0.5, size * 0.006);
    const shown = [];
    for (let index = 0; index < count; index += 1) shown.push(px(index));
    for (let a = 0; a < shown.length; a += 1) {
      const p = shown[a]!;
      if (p.ink < 0.06) continue;
      for (let b = a + 1; b < shown.length; b += 1) {
        const q = shown[b]!;
        if (q.ink < 0.06) continue;
        const dx = p.x - q.x;
        if (dx > limit || dx < -limit) continue;
        const dy = p.y - q.y;
        if (dy > limit || dy < -limit) continue;
        const dz = (p.z - q.z) * reach;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (distance > limit) continue;
        context.globalAlpha =
          strength *
          (1 - distance / limit) *
          0.75 *
          (p.ink + q.ink) *
          0.5 *
          (0.2 + 0.8 * depthOf((p.z + q.z) / 2));
        context.beginPath();
        context.moveTo(cx + p.x, cy + p.y);
        context.lineTo(cx + q.x, cy + q.y);
        context.stroke();
      }
    }
  }

  for (let index = 0; index < count; index += 1) {
    const p = px(index);
    if (p.ink < 0.02) continue;
    const depth = depthOf(p.z);
    const r =
      radius *
      (0.6 + 0.6 * depth) *
      p.size *
      (finish === "links" ? 0.8 : finish === "trails" ? 0.72 : 1);
    context.globalAlpha = strength * Math.min(1, p.ink * (0.22 + 0.9 * depth));
    context.beginPath();
    context.arc(cx + p.x, cy + p.y, r, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

const STILL_AT = 1.45;

export interface ThinkingOrbsProps
  extends Omit<ComponentProps<"span">, "children"> {
  state?: ThinkingOrbsState;
  size?: number;
  finish?: ThinkingOrbsFinish;
  tone?: ThinkingOrbsTone;
  level?: number | { current: number };
  speed?: number;
  count?: number;
  interactive?: boolean;
  label?: string;
  children?: ReactNode;
}

export function ThinkingOrbs({
  state = "thinking",
  size = 40,
  finish = "dots",
  tone = "auto",
  level = 0.5,
  speed = 1,
  count: countProp,
  interactive = size >= 40,
  label,
  className = "",
  children,
  style,
  ...props
}: ThinkingOrbsProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const natural = Math.max(8, countProp ?? pointsFor(size));
  const count =
    finish === "links"
      ? Math.min(natural, 190)
      : finish === "trails"
        ? Math.max(24, Math.round(natural * 0.6))
        : natural;
  const swarm = useRef<Swarm | null>(null);
  const trail = useRef<Trail | null>(null);
  const clock = useRef({ last: 0, time: 0 });
  const lean = useRef({ x: 0, y: 0, by: 0, inside: false });

  const draw = (seconds: number) => {
    const node = canvas.current;
    if (!node) return;
    const since = clock.current.last
      ? Math.min(0.1, seconds - clock.current.last)
      : 0;
    clock.current.last = seconds;
    clock.current.time += since * speed;
    const now = still ? seconds : clock.current.time;

    if (!swarm.current || swarm.current.count !== count) {
      swarm.current = new Swarm(
        count,
        state,
        still ? now - STILL_AT : now,
      );
    }
    if (still) swarm.current.set(state, now - STILL_AT, true);
    else swarm.current.set(state, now);

    const context = contextOf(node, size, size);
    if (!context) return;
    const from = lean.current;
    from.by += ((from.inside ? 1 : 0) - from.by) * Math.min(1, since * 9);
    const loud = typeof level === "number" ? level : level.current;
    const points = swarm.current.step(now, Math.min(1, Math.max(0, loud)));
    if (finish === "trails") {
      if (!trail.current || trail.current.places.length !== count * 3 * TAIL) {
        trail.current = makeTrail(count);
      }
      remember(trail.current, points, count, now);
    }
    paint({
      context,
      points,
      past: finish === "trails" ? (trail.current ?? undefined) : undefined,
      count,
      cx: size / 2,
      cy: size / 2,
      reach: size * 0.43,
      size,
      finish,
      colour: getComputedStyle(node).color,
      lean: interactive && !still ? from : undefined,
    });
  };

  const still = useClock(
    canvas,
    (seconds) => draw(seconds),
    `${state}${size}${finish}${tone}${count}`,
  );

  const spoken = label ?? ORB_STATE_LABEL[state];

  return (
    <span
      role="status"
      data-slot="thinking-orbs"
      data-state={state}
      className={`inline-flex min-w-0 shrink-0 items-center gap-2.5 align-middle text-inherit ${className}`}
      style={style}
      {...props}
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        data-slot="thinking-orbs-canvas"
        className="block shrink-0"
        style={{
          width: size,
          height: size,
          color: toneColour(tone, state),
          transition: "color 600ms ease",
        }}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          lean.current.x = event.clientX - box.left - box.width / 2;
          lean.current.y = event.clientY - box.top - box.height / 2;
          lean.current.inside = true;
        }}
        onPointerLeave={() => {
          lean.current.inside = false;
        }}
      />
      {children ?? <span className="sr-only">{spoken}</span>}
    </span>
  );
}

/** Compact status orb for pills, alerts and buttons. */
export function StatusOrb({
  state,
  size = 18,
  tone = "auto",
  className = "",
  label,
}: {
  state: ThinkingOrbsState;
  size?: number;
  tone?: ThinkingOrbsTone;
  className?: string;
  label?: string;
}) {
  return (
    <ThinkingOrbs
      state={state}
      size={size}
      tone={tone}
      interactive={false}
      label={label ?? ORB_STATE_LABEL[state]}
      className={className}
      count={Math.max(24, Math.round(pointsFor(size) * 0.55))}
    />
  );
}

export function orderStatusToOrb(
  status: string,
): { state: ThinkingOrbsState; tone: ThinkingOrbsTone } {
  switch (status) {
    case "done":
      return { state: "done", tone: "success" };
    case "error":
    case "failed":
    case "rejected":
      return { state: "error", tone: "destructive" };
    case "needs_confirmation":
      return { state: "waiting", tone: "warning" };
    case "running":
      return { state: "thinking", tone: "current" };
    case "accepted_stub":
      return { state: "thinking", tone: "info" };
    default:
      return { state: "idle", tone: "current" };
  }
}

export function activityToOrbState(input: {
  mode?: "waiting" | "active" | "stale" | "critical";
  kind?: string | null;
}): ThinkingOrbsState {
  const { mode, kind } = input;
  if (mode === "critical") return "waiting";
  if (mode === "waiting") return "idle";
  if (mode === "stale") return "waiting";
  if (kind === "writing") return "writing";
  if (kind === "tool") return "searching";
  if (kind === "reading") return "reading";
  if (kind === "user") return "waiting";
  if (kind === "error") return "error";
  if (kind === "waiting") return "waiting";
  if (kind === "boot") return "idle";
  if (kind === "solving") return "solving";
  return "thinking";
}
