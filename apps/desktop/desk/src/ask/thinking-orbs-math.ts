/**
 * Thinking orb bodies and morph math (PanelUI). Pure typed-array arithmetic.
 */

export type OrbState =
  | "idle"
  | "thinking"
  | "searching"
  | "reading"
  | "writing"
  | "solving"
  | "listening"
  | "waiting"
  | "done"
  | "error";

export const ORB_STATES: readonly OrbState[] = [
  "idle",
  "thinking",
  "searching",
  "reading",
  "writing",
  "solving",
  "listening",
  "waiting",
  "done",
  "error",
];

export const STRIDE = 5;
export const MORPH = 0.95;

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));
const smooth = (value: number) => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};
const settle = (value: number) => {
  const x = clamp(value);
  const c = 1.12;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

export const hash = (index: number) => {
  const x = Math.sin(index * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

export function pointsFor(size: number): number {
  return Math.round(clamp(26 + size * 2.7, 54, 560));
}

interface Frame {
  time: number;
  level: number;
}

type Body = (out: Float32Array, index: number, count: number, frame: Frame) => void;

function put(
  out: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  ink: number,
  size = 1,
) {
  const at = index * STRIDE;
  out[at] = x;
  out[at + 1] = y;
  out[at + 2] = z;
  out[at + 3] = ink;
  out[at + 4] = size;
}

function putTurned(
  out: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  turn: number,
  tip: number,
  ink: number,
  size = 1,
) {
  const cosT = Math.cos(turn);
  const sinT = Math.sin(turn);
  const x1 = x * cosT + z * sinT;
  const z1 = -x * sinT + z * cosT;
  const cosP = Math.cos(tip);
  const sinP = Math.sin(tip);
  put(out, index, x1, y * cosP - z1 * sinP, y * sinP + z1 * cosP, ink, size);
}

function spherePoint(index: number, count: number) {
  const y = 1 - (2 * (index + 0.5)) / count;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = index * GOLDEN;
  return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
}

const idle: Body = (out, index, count, { time }) => {
  const r = Math.sqrt((index + 0.5) / count) * 0.96;
  const a = index * GOLDEN + time * 0.16;
  const swell = Math.sin(r * 5.2 - time * 1.5);
  putTurned(
    out,
    index,
    Math.cos(a) * r,
    swell * 0.1,
    Math.sin(a) * r,
    0,
    -1.02,
    0.42 + swell * 0.26,
    0.95 + swell * 0.2,
  );
};

const thinking: Body = (out, index, count, { time }) => {
  const p = spherePoint(index, count);
  const lift =
    Math.sin(p.x * 2.7 + time * 1.7) * 0.5 +
    Math.sin(p.y * 3.1 - time * 1.35 + 1.2) * 0.5 +
    Math.sin(p.z * 2.3 + time * 1.1 + p.x * 1.6) * 0.5;
  const r = 0.8 + lift * 0.13;
  putTurned(
    out,
    index,
    p.x * r,
    p.y * r,
    p.z * r,
    time * 0.55,
    0.32,
    0.5 + lift * 0.32,
    1 + lift * 0.3,
  );
};

const searching: Body = (out, index, count, { time }) => {
  const p = spherePoint(index, count);
  const turn = time * 0.3;
  const lon = Math.atan2(p.x, p.z) + turn;
  const beam = time * 2.1;
  const behind = (((beam - lon) % TAU) + TAU) % TAU;
  const ahead = TAU - behind;
  const lit =
    ahead < 0.25
      ? smooth(1 - ahead / 0.25)
      : smooth(1 - behind / 1.5) ** 1.5;
  const glow = lit * Math.min(1, Math.hypot(p.x, p.z) * 1.6);
  const r = 0.84 + glow * 0.1;
  putTurned(
    out,
    index,
    p.x * r,
    p.y * r,
    p.z * r,
    turn,
    0.36,
    0.16 + glow * 0.84,
    0.82 + glow * 0.73,
  );
};

const READING_LINES = 7;

const reading: Body = (out, index, count, { time }) => {
  const perLine = Math.max(6, Math.floor(count / READING_LINES));
  const line = Math.min(READING_LINES - 1, Math.floor(index / perLine));
  const along = (index - line * perLine + 0.5) / perLine;
  const a = along * TAU;
  const y = 0.74 - (line / (READING_LINES - 1)) * 1.48;
  const gap =
    Math.sin(a * 5 + line * 2.4) + Math.sin(a * 3 - line * 1.7) < -0.95;
  const head = (time * 1.25) % READING_LINES;
  const readingNow = Math.floor(head) === line;
  const reached = head - line;
  const lit = readingNow ? (along < reached ? 1 : 0.3) : 0.3;
  const trailing =
    !readingNow && reached > 0 && reached < 2 ? (1 - reached / 2) * 0.4 : 0;
  const r = 0.74;
  const turn = time * 0.32 * (line % 2 ? 1 : -1) * 0.5 + time * 0.18;
  putTurned(
    out,
    index,
    Math.sin(a) * r,
    y,
    Math.cos(a) * r,
    turn,
    0.2,
    gap ? 0 : clamp(lit + trailing),
    readingNow && along < reached ? 1.25 : 0.95,
  );
};

const writing: Body = (out, index, count, { time }) => {
  const head = (time * 0.5) % 1.3;
  const fade = head > 1 ? 1 - (head - 1) / 0.3 : 1;
  const onStrand = index % 5 < 3;
  let u: number;
  let across: number;
  if (onStrand) {
    const order = Math.floor(index / 5) * 3 + (index % 5);
    const total = Math.ceil((count * 3) / 5);
    u = Math.floor(order / 2) / Math.max(1, Math.ceil(total / 2) - 1);
    across = order % 2 ? 1 : -1;
  } else {
    const order = Math.floor(index / 5) * 2 + (index % 5) - 3;
    const total = Math.ceil((count * 2) / 5);
    const rungs = Math.max(5, Math.min(11, Math.round(total / 5)));
    const each = Math.max(1, Math.ceil(total / rungs));
    const rung = Math.floor(order / each);
    u = (rung + 0.5) / rungs;
    across = (((order % each) + 1) / (each + 1)) * 2 - 1;
  }
  const drawn = head - u;
  const a = u * Math.PI * 2.5 + time * 1.15;
  const near = drawn >= 0 ? Math.max(0, 1 - drawn / 0.16) : 0;
  const r = (0.52 + near * 0.08) * across;
  const rest = onStrand ? 0.46 : 0.24;
  const ink =
    drawn < 0
      ? 0.07
      : 0.07 + (rest + near * (0.9 - rest)) * Math.max(0.1, fade);
  put(
    out,
    index,
    Math.sin(a) * r,
    0.88 - u * 1.76,
    Math.cos(a) * r,
    ink,
    (onStrand ? 1 : 0.8) + near * 0.6,
  );
};

const solving: Body = (out, index, count, { time }) => {
  const face = index % 6;
  const perFace = Math.max(1, Math.floor(count / 6));
  const within = Math.floor(index / 6);
  const side = Math.max(2, Math.round(Math.sqrt(perFace)));
  const col = within % side;
  const row = Math.floor(within / side);
  const spare = row >= side;
  const half = 0.58;
  const at = (n: number) => -half + (2 * half * (n + 0.5)) / side;
  const u = at(col);
  const v = at(Math.min(row, side - 1));
  const point: [number, number, number] =
    face === 0
      ? [half, u, v]
      : face === 1
        ? [-half, u, v]
        : face === 2
          ? [u, half, v]
          : face === 3
            ? [u, -half, v]
            : face === 4
              ? [u, v, half]
              : [u, v, -half];
  const beat = time / 0.95;
  const step = Math.floor(beat);
  const axis = (step * 2 + Math.floor(step / 3)) % 3;
  const slice = (step * 5 + 1) % 3;
  const low = -half - 0.001 + (slice * 2 * half) / 3;
  const inSlice =
    point[axis]! >= low && point[axis]! <= low + (2 * half) / 3 + 0.002;
  if (inSlice) {
    const turned =
      settle(clamp((beat - step) / 0.72)) *
      (Math.PI / 2) *
      (step % 2 ? -1 : 1);
    const b = (axis + 1) % 3;
    const c = (axis + 2) % 3;
    const pb = point[b]!;
    const pc = point[c]!;
    point[b] = pb * Math.cos(turned) - pc * Math.sin(turned);
    point[c] = pb * Math.sin(turned) + pc * Math.cos(turned);
  }
  putTurned(
    out,
    index,
    point[0],
    point[1],
    point[2],
    0.65 + time * 0.32,
    0.5,
    spare ? 0 : inSlice ? 1 : 0.42,
    inSlice ? 1.15 : 0.95,
  );
};

const LISTENING_RINGS = 9;

const listening: Body = (out, index, count, { time, level }) => {
  const ring = index % LISTENING_RINGS;
  const perRing = Math.max(1, Math.ceil(count / LISTENING_RINGS));
  const along = Math.floor(index / LISTENING_RINGS) / perRing;
  const k = ring / (LISTENING_RINGS - 1);
  const shape = Math.sin(Math.PI * (0.12 + k * 0.76));
  const beat =
    0.5 +
    0.5 *
      Math.sin(time * 7.3 + ring * 1.9) *
      Math.cos(time * 4.1 - ring * 0.8);
  const loud = level * (0.35 + 0.65 * beat);
  const r = shape * (0.4 + 0.52 * loud);
  const a = along * TAU + time * (0.5 + ring * 0.05) * (ring % 2 ? -1 : 1);
  putTurned(
    out,
    index,
    Math.sin(a) * r,
    0.78 - k * 1.56,
    Math.cos(a) * r,
    0,
    0.42,
    0.35 + loud * 0.65,
    0.9 + loud * 0.5,
  );
};

const waiting: Body = (out, index, count, { time }) => {
  const u = (index + 0.5) / count;
  const a = u * TAU;
  const tube = hash(index) * TAU;
  const breath = 1 + Math.sin(time * 1.6) * 0.04;
  const r = (0.74 + Math.cos(tube) * 0.1) * breath;
  const behind = (((time * 1.1 - a) % TAU) + TAU) % TAU;
  const lit = smooth(1 - behind / 2.4);
  putTurned(
    out,
    index,
    Math.cos(a) * r,
    Math.sin(a) * r,
    Math.sin(tube) * 0.1,
    Math.sin(time * 0.6) * 0.5,
    0.18,
    0.2 + lit * 0.8,
    0.85 + lit * 0.4,
  );
};

const TICK: readonly [number, number][] = [
  [-0.42, 0.02],
  [-0.13, 0.31],
  [0.44, -0.3],
];

function onTick(u: number, off: number): [number, number] {
  const [a, b, c] = TICK as [
    [number, number],
    [number, number],
    [number, number],
  ];
  const normal = (p: [number, number], q: [number, number]) => {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(q[1] - p[1]) / length, -(q[0] - p[0]) / length] as const;
  };
  const n1 = normal(a, b);
  const n2 = normal(b, c);
  const mx = n1[0] + n2[0];
  const my = n1[1] + n2[1];
  const reach = (2 * off) / (mx * mx + my * my);
  const start = [a[0] + n1[0] * off, a[1] + n1[1] * off] as const;
  const foot = [b[0] + mx * reach, b[1] + my * reach] as const;
  const tip = [c[0] + n2[0] * off, c[1] + n2[1] * off] as const;
  const first = Math.hypot(foot[0] - start[0], foot[1] - start[1]);
  const second = Math.hypot(tip[0] - foot[0], tip[1] - foot[1]);
  const at = u * (first + second);
  if (at <= first) {
    const t = at / first;
    return [
      start[0] + (foot[0] - start[0]) * t,
      start[1] + (foot[1] - start[1]) * t,
    ];
  }
  const t = (at - first) / second;
  return [foot[0] + (tip[0] - foot[0]) * t, foot[1] + (tip[1] - foot[1]) * t];
}

const done: Body = (out, index, count, { time }) => {
  if (index % 4 === 0) {
    const total = Math.ceil(count / 4);
    const order = index / 4;
    const rows = Math.max(1, Math.min(4, Math.round(total / 18)));
    const perRow = Math.floor(total / rows);
    const row = Math.min(rows - 1, Math.floor(order / Math.max(1, perRow)));
    const inRow = row === rows - 1 ? total - perRow * (rows - 1) : perRow;
    const u = (order - row * perRow) / Math.max(1, inRow - 1);
    const [x, y] = onTick(Math.min(1, u), (row - (rows - 1) / 2) * 0.078);
    const reached = smooth((time - 0.35 - u * 0.4) / 0.2);
    put(
      out,
      index,
      x * (1 - 0.06),
      y * (1 - 0.06),
      0.4,
      0.3 + reached * 0.7,
      1.05 + (1 - reached) * 0.25,
    );
    return;
  }
  const order = index - Math.ceil(index / 4);
  const total = Math.max(1, count - Math.ceil(count / 4));
  const ring = order % 3;
  const a = (order / total) * TAU - Math.PI / 2 + time * (ring === 2 ? -0.1 : 0.12);
  const pulse = Math.max(0, 1 - Math.abs(time - 0.8) / 0.35) * 0.06;
  const r = 0.76 + ring * 0.095 + pulse * (ring + 1) * 0.5;
  put(out, index, Math.cos(a) * r, Math.sin(a) * r, 0, [0.5, 0.32, 0.18][ring]!, 0.82);
};

const error: Body = (out, index, count, { time }) => {
  const shake = Math.sin(time * 26) * 0.09 * Math.exp(-time * 3.2);
  if (index % 4 === 0) {
    const total = Math.ceil(count / 4);
    const order = index / 4;
    const wide = count > 200 ? 3 : 2;
    const rows = Math.ceil(total / wide);
    const row = Math.floor(order / wide);
    const u = row / Math.max(1, rows - 1);
    const across = ((order % wide) - (wide - 1) / 2) / (wide / 2);
    const bar = u < 0.8;
    const x = across * (bar ? 0.15 - (u / 0.8) * 0.045 : 0.12);
    const y = bar ? -0.56 + (u / 0.8) * 0.74 : 0.36 + ((u - 0.8) / 0.2) * 0.16;
    put(out, index, x + shake, y, 0.4, 1, 1.05);
    return;
  }
  const p = spherePoint(index, count);
  const drift = 0.84 + Math.sin(time * 1.3 + hash(index) * TAU) * 0.1;
  putTurned(
    out,
    index,
    p.x * drift + shake * 0.5,
    p.y * drift,
    p.z * drift,
    time * 0.18,
    0.3,
    0.28,
    0.85,
  );
};

const BODIES: Record<OrbState, Body> = {
  idle,
  thinking,
  searching,
  reading,
  writing,
  solving,
  listening,
  waiting,
  done,
  error,
};

export function bodyAt(
  out: Float32Array,
  state: OrbState,
  count: number,
  time: number,
  level = 0.5,
): Float32Array {
  const body = BODIES[state];
  const frame = { time, level };
  for (let index = 0; index < count; index += 1) body(out, index, count, frame);
  return out;
}

export class Swarm {
  readonly count: number;
  readonly points: Float32Array;
  private readonly target: Float32Array;
  private readonly from: Float32Array;
  private state: OrbState;
  private since: number;
  private moving = false;

  constructor(count: number, state: OrbState, now: number) {
    this.count = count;
    this.points = new Float32Array(count * STRIDE);
    this.target = new Float32Array(count * STRIDE);
    this.from = new Float32Array(count * STRIDE);
    this.state = state;
    this.since = now;
    bodyAt(this.points, state, count, 0);
  }

  set(state: OrbState, now: number, instant = false) {
    if (state === this.state) return;
    this.from.set(this.points);
    this.state = state;
    this.since = now;
    this.moving = !instant;
  }

  step(now: number, level = 0.5): Float32Array {
    const time = Math.max(0, now - this.since);
    bodyAt(this.target, this.state, this.count, time, level);
    if (!this.moving || time >= MORPH) {
      this.moving = false;
      this.points.set(this.target);
      return this.points;
    }
    for (let index = 0; index < this.count; index += 1) {
      const at = index * STRIDE;
      const wait = hash(index + 3) * 0.32;
      const e = smooth((time / MORPH - wait) / (1 - wait));
      const swing = Math.sin(e * Math.PI);
      const turn = swing * 0.55 * (hash(index + 71) > 0.5 ? 1 : -1);
      const x = this.from[at]! + (this.target[at]! - this.from[at]!) * e;
      const y = this.from[at + 1]! + (this.target[at + 1]! - this.from[at + 1]!) * e;
      const z = this.from[at + 2]! + (this.target[at + 2]! - this.from[at + 2]!) * e;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const out = 1 + swing * 0.1;
      this.points[at] = (x * cos + z * sin) * out;
      this.points[at + 1] = y * out;
      this.points[at + 2] = (-x * sin + z * cos) * out;
      for (let k = 3; k < STRIDE; k += 1) {
        this.points[at + k] =
          this.from[at + k]! + (this.target[at + k]! - this.from[at + k]!) * e;
      }
    }
    return this.points;
  }
}
