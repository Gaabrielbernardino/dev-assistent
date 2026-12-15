import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  LUCIDE,
  STAGE_LUCIDE_ICONS,
  strokeLucideIcon,
  type LucideIconPayload,
} from "./lucide-icon-data";

export type WorkTreeStatus =
  | "pending"
  | "running"
  | "need-help"
  | "completed"
  | "failed";

/** Nó da árvore de trabalho (etapa do plano). */
export type WorkTreeItem = {
  label: string;
  /** Ícone Lucide da etapa (quando pendente). */
  icon?: LucideIconPayload;
  status?: WorkTreeStatus;
  /** Cor do ícone; default = ink do tema. */
  tint?: string;
};

export type WorkTreeWheelProps = {
  items: WorkTreeItem[];
  active?: number;
  defaultActive?: number;
  onActiveChange?: (index: number) => void;
  autoplay?: boolean;
  interval?: number;
  pauseOnHover?: boolean;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  /** Rótulo do hub (projeto). */
  hubLabel?: string;
  className?: string;
  style?: CSSProperties;
};

export const WORK_TREE_ICONS = {
  pending: LUCIDE.circle,
  running: LUCIDE.loaderCircle,
  done: LUCIDE.check,
  help: LUCIDE.circleAlert,
  fail: LUCIDE.circleX,
  project: LUCIDE.star,
} as const;

/** @deprecated use STAGE_LUCIDE_ICONS */
export const STAGE_ICON_PATHS = STAGE_LUCIDE_ICONS;

function shortLabel(text: string, max = 14): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

// Geometria do Tool Wheel (proporção fixa — não esticar só a altura).
const BOX_W = 939;
const BOX_H = 698;
const FR = { l: 24.5, r: 915.5, t: 13.5, b: 684.5 };
const CX = 469;
const RING_CY = 180;
const RING_R = 391;
const SLOT_DEG = 25.58;
const HUB_CY = 347;
const FOCUS_CY = 560.5;
const DISC_R = 36;
const BIG = 1.735;
const HUB_R = 62.5;
const HALO_R = 69.5;
const PULL = 10.5;
const ICON = 32;

const ROT_DUR = 14.53 / 30;
const ROT_LEAD = (66 - 50.93) / 30;
const SWITCH_AT = 0.518;
const SCALE_DUR = 9.5 / 30;
const COMET_LEN = 30;
const CHARS = "{}[]()<>/*@%&#:;+=01";

const TRACKS: [number, number, number, string][] = [
  [161.1, 64.72, 0.477, "000000000000001111111110111111111100000011111111111110010000000000"],
  [-152.9, 68.57, 0.305, "000000000000011111111111111110100011111111111111111111110000000000"],
  [62.5, 69.84, 0.387, "000000001000111111011011111111111111101111111011001110000000000000"],
  [10.2, 66.69, 0.281, "000000000000010110011110000001111111111111111111110000000000000000"],
  [-107.5, 64.17, 0.324, "000000000000000000000100010111111111111110001111111111101111110000"],
  [-56.8, 65.33, 0.334, "000000000000000000000001111111111111111111111111001111111111000000"],
  [114.4, 67.82, 0.097, "000000000000000000000000000000111111111101001111100000000000000000"],
];

type Tween = { from: number; to: number; start: number };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeInOutQuad = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;

type ThemeColors = {
  background: string;
  surface: string;
  color: string;
  mutedColor: string;
  accent: string;
  signal: string;
  lineColor: string;
  success: string;
  warning: string;
  danger: string;
};

function readTheme(el: HTMLElement | null): ThemeColors {
  if (!el || typeof getComputedStyle === "undefined") {
    return {
      background: "#0c0d10",
      surface: "rgba(28, 29, 34, 0.85)",
      color: "#f4f5f7",
      mutedColor: "#a8adb6",
      accent: "#70b8ff",
      signal: "#70b8ff",
      lineColor: "rgba(255, 255, 255, 0.12)",
      success: "#3dd68c",
      warning: "#ffca16",
      danger: "#ff9592",
    };
  }
  const s = getComputedStyle(el);
  const v = (name: string, fallback: string) => {
    const raw = s.getPropertyValue(name).trim();
    return raw || fallback;
  };
  return {
    background: v("--canvas", "#0c0d10"),
    surface: v("--surface", "rgba(28, 29, 34, 0.85)"),
    color: v("--fg", "#f4f5f7"),
    mutedColor: v("--fg-muted", "#a8adb6"),
    accent: v("--accent", "#70b8ff"),
    signal: v("--accent", "#70b8ff"),
    lineColor: v("--line", "rgba(255, 255, 255, 0.12)"),
    success: v("--success", "#3dd68c"),
    warning: v("--warning", "#ffca16"),
    danger: v("--danger", "#ff9592"),
  };
}

function statusStroke(
  status: WorkTreeStatus | undefined,
  C: ThemeColors,
): { stroke: string; width: number } {
  switch (status) {
    case "need-help":
      return { stroke: C.warning, width: 2.4 };
    case "running":
      return { stroke: C.accent, width: 2.2 };
    case "completed":
      return { stroke: C.success, width: 1.8 };
    case "failed":
      return { stroke: C.danger, width: 1.8 };
    default:
      return { stroke: C.lineColor, width: 1.1 };
  }
}

function statusIcon(
  item: WorkTreeItem,
  index: number,
): LucideIconPayload {
  if (item.status === "completed") return WORK_TREE_ICONS.done;
  if (item.status === "failed") return WORK_TREE_ICONS.fail;
  if (item.status === "need-help") return WORK_TREE_ICONS.help;
  if (item.status === "running") return WORK_TREE_ICONS.running;
  return (
    item.icon ?? STAGE_LUCIDE_ICONS[index % STAGE_LUCIDE_ICONS.length]
  );
}

function statusIconTint(
  item: WorkTreeItem,
  C: ThemeColors,
): string {
  if (item.tint) return item.tint;
  switch (item.status) {
    case "completed":
      return C.success;
    case "failed":
      return C.danger;
    case "need-help":
      return C.warning;
    case "running":
      return C.accent;
    default:
      return C.mutedColor;
  }
}

/**
 * Árvore de trabalho em anel — etapas do plano orbitam o hub;
 * o foco fica no slot inferior (inspirado no Tool Wheel / Louis Studios).
 */
export function WorkTreeWheel({
  items,
  active,
  defaultActive = 0,
  onActiveChange,
  autoplay = false,
  interval = 2.4,
  pauseOnHover = true,
  eyebrow = "ÁRVORE DE TRABALHO",
  title,
  subtitle,
  hubLabel,
  className,
  style,
}: WorkTreeWheelProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [announce, setAnnounce] = useState("");
  const [focusRing, setFocusRing] = useState(false);
  const [textExtra, setTextExtra] = useState(0);
  const [theme, setTheme] = useState<ThemeColors>(() => readTheme(null));

  const n = Math.max(1, items.length);
  const controlled = active !== undefined;
  const start = mod(Math.round(controlled ? (active as number) : defaultActive), n);

  const live = useRef({
    T: 0,
    last: -1,
    rot0: start,
    rot1: start,
    animStart: -1,
    animDur: ROT_DUR,
    nextStepAt: interval - ROT_LEAD,
    manualEnd: -10,
    shown: start,
    scales: new Map<number, Tween>([
      [start, { from: 0, to: 1, start: -0.25 }],
      [start - 1, { from: 1, to: 0, start: -0.25 }],
    ]),
    hover: false,
    onscreen: true,
    reduced: false,
  });

  const propsRef = useRef({
    items,
    n,
    autoplay,
    interval,
    pauseOnHover,
    controlled,
    onActiveChange,
    focusRing,
    hubLabel,
  });
  propsRef.current = {
    items,
    n,
    autoplay,
    interval,
    pauseOnHover,
    controlled,
    onActiveChange,
    focusRing,
    hubLabel,
  };

  const rotAt = (T: number) => {
    const L = live.current;
    if (L.animStart < 0 || T >= L.animStart + L.animDur) return L.rot1;
    if (T <= L.animStart) return L.rot0;
    return L.rot0 + (L.rot1 - L.rot0) * ((T - L.animStart) / L.animDur);
  };
  const scaleOf = (j: number, T: number) => {
    const L = live.current;
    const tw = L.scales.get(j);
    if (!tw) return 0;
    const d = L.reduced ? 0 : SCALE_DUR;
    const p = d <= 0 ? 1 : easeInOutQuad(clamp01((T - tw.start) / d));
    return tw.from + (tw.to - tw.from) * p;
  };

  const goTo = useCallback((target: number) => {
    const L = live.current;
    const { n: count } = propsRef.current;
    const cur = L.rot1;
    let delta = mod(target - mod(cur, count), count);
    if (delta > count / 2) delta -= count;
    if (delta === 0) return;
    const now = L.T;
    const from = rotAt(now);
    L.rot0 = from;
    L.rot1 = cur + delta;
    L.animStart = now;
    L.animDur = L.reduced
      ? 0.0001
      : ROT_DUR * Math.sqrt(Math.abs(L.rot1 - from));
    L.manualEnd = now + L.animDur;
  }, []);

  useEffect(() => {
    const el = textRef.current;
    if (!el || size.w === 0) return;
    const measure = () => {
      const k = Math.min(size.w / BOX_W, size.h / BOX_H);
      const extra = Math.max(0, el.offsetHeight - 131.3 * k - 1.5);
      setTextExtra((prev) => (Math.abs(prev - extra) > 0.5 ? extra : prev));
    };
    measure();
    void document.fonts?.ready?.then(measure);
  }, [size.w, size.h, eyebrow, title, subtitle]);

  useEffect(() => {
    if (controlled) goTo(mod(Math.round(active as number), n));
  }, [active, controlled, n, goTo]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const refresh = () => setTheme(readTheme(el));
    refresh();
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      refresh();
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    const mo = new MutationObserver(refresh);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  useEffect(() => {
    const L = live.current;
    const mq =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const upd = () => {
      L.reduced = Boolean(mq?.matches);
    };
    upd();
    mq?.addEventListener?.("change", upd);
    let io: IntersectionObserver | null = null;
    if (rootRef.current && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (es) => {
          L.onscreen = es[es.length - 1]?.isIntersecting ?? true;
        },
      );
      io.observe(rootRef.current);
    }
    return () => {
      mq?.removeEventListener?.("change", upd);
      io?.disconnect();
    };
  }, []);

  const extraRef = useRef(0);
  extraRef.current = textExtra;

  const layout = (w: number, h: number) => {
    const k = Math.min(w / BOX_W, h / BOX_H);
    const dy = Math.min(extraRef.current, Math.max(0, h - BOX_H * k));
    return { k, ox: (w - BOX_W * k) / 2, oy: (h - BOX_H * k - dy) / 2, dy };
  };

  const placeItems = (T: number) => {
    const rot = rotAt(T);
    const out: { j: number; x: number; y: number; s: number }[] = [];
    const lo = Math.floor(rot) - 6;
    const hi = Math.ceil(rot) + 6;
    for (let j = lo; j <= hi; j++) {
      const off = j - rot;
      if (Math.abs(off) > 5.6) continue;
      const deg = 90 + off * SLOT_DEG;
      const dd = Math.abs(deg - 90);
      const pull = PULL * Math.max(0, 1 - (dd / 12) * (dd / 12));
      const a = (deg * Math.PI) / 180;
      const r = RING_R - pull;
      out.push({
        j,
        x: CX + r * Math.cos(a),
        y: RING_CY + r * Math.sin(a),
        s: 1 + (BIG - 1) * scaleOf(j, T),
      });
    }
    out.sort((p, q) => p.s - q.s);
    return out;
  };

  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || size.w === 0 || size.h === 0) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const L = live.current;
    let raf = 0;

    const commitActive = (T: number) => {
      const rot = rotAt(T);
      const next = Math.floor(rot + (1 - SWITCH_AT));
      while (L.shown !== next) {
        const dir = next > L.shown ? 1 : -1;
        const to = L.shown + dir;
        const cross =
          dir > 0 ? to - (1 - SWITCH_AT) : L.shown - (1 - SWITCH_AT);
        let tc = T;
        if (L.animStart >= 0 && L.rot1 !== L.rot0) {
          tc =
            L.animStart +
            L.animDur * ((cross - L.rot0) / (L.rot1 - L.rot0));
        }
        if (!(tc <= T)) tc = T;
        const prev = L.shown;
        L.scales.set(prev, { from: scaleOf(prev, tc), to: 0, start: tc });
        L.scales.set(to, { from: scaleOf(to, tc), to: 1, start: tc });
        L.shown = to;
        const idx = mod(to, propsRef.current.n);
        propsRef.current.onActiveChange?.(idx);
        setAnnounce(
          `${propsRef.current.items[idx]?.label ?? ""}, ${idx + 1} de ${propsRef.current.n}`,
        );
      }
      for (const [j, tw] of L.scales) {
        if (tw.to === 0 && T - tw.start > SCALE_DUR + 0.05) L.scales.delete(j);
      }
    };

    const draw = (T: number) => {
      const C = themeRef.current;
      const P = propsRef.current;
      const { k, ox, oy, dy } = layout(size.w, size.h);
      const X = (x: number) => ox + x * k;
      const Y = (y: number) => oy + dy + y * k;
      const textBottom =
        dy > 0 && textRef.current
          ? oy + 31 * k + textRef.current.offsetHeight + 6
          : -1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);

      ctx.save();
      ctx.beginPath();
      const clipTop = Math.max(oy + (FR.t + 0.5) * k, textBottom);
      const clipBottom = Y(FR.b - 0.5);
      const clipH = Math.max(0, clipBottom - clipTop);
      if (clipH > 0) {
        ctx.rect(X(FR.l + 0.5), clipTop, (FR.r - FR.l - 1) * k, clipH);
        ctx.clip();
      }

      ctx.strokeStyle = C.lineColor;
      ctx.lineWidth = Math.max(1, k);
      ctx.beginPath();
      ctx.arc(X(CX), Y(RING_CY), RING_R * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(X(CX), Y(HUB_CY + HALO_R));
      ctx.lineTo(X(CX), Y(FOCUS_CY - HALO_R));
      ctx.stroke();

      const halo = (cy: number) => {
        ctx.beginPath();
        ctx.arc(X(CX), Y(cy), HALO_R * k, 0, Math.PI * 2);
        ctx.fillStyle = C.background;
        ctx.fill();
        ctx.strokeStyle = C.lineColor;
        ctx.lineWidth = Math.max(1, k);
        ctx.stroke();
      };
      halo(HUB_CY);
      halo(FOCUS_CY);

      const disc = (
        x: number,
        y: number,
        r: number,
        stroke: string,
        strokeWidth: number,
        glow?: string,
      ) => {
        if (glow) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, r + 5 * k, 0, Math.PI * 2);
          ctx.fillStyle = glow;
          ctx.globalAlpha = 0.22;
          ctx.fill();
          ctx.restore();
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = C.surface;
        ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
        ctx.shadowBlur = 8 * k * dpr;
        ctx.shadowOffsetY = 3 * k * dpr;
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, strokeWidth * k);
        ctx.stroke();
      };

      const placed = placeItems(T);
      for (const it of placed) {
        const x = X(it.x);
        const y = Y(it.y);
        const r = DISC_R * it.s * k;
        if (y + r * 1.4 < oy + FR.t * k) continue;
        const idx = mod(it.j, P.n);
        const item = P.items[idx];
        const ring = statusStroke(item?.status, C);
        const glow =
          item?.status === "need-help"
            ? C.warning
            : item?.status === "running"
              ? C.accent
              : undefined;
        disc(x, y, r, ring.stroke, ring.width, glow);

        const icon = statusIcon(item ?? { label: "" }, idx);
        const sz = ICON * it.s * k * 0.72;
        const spin =
          item?.status === "running" ? T * Math.PI * 2 * 0.9 : 0;
        strokeLucideIcon(
          ctx,
          icon,
          x,
          y,
          sz,
          statusIconTint(item ?? { label: "" }, C),
          2.15,
          spin,
        );
      }

      // Nomes das etapas (fora do disco, radial).
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const it of placed) {
        const idx = mod(it.j, P.n);
        const item = P.items[idx];
        if (!item?.label) continue;
        const r = DISC_R * it.s;
        const dx = it.x - CX;
        const dy = it.y - RING_CY;
        const len = Math.hypot(dx, dy) || 1;
        const outward = r + 16;
        const lx = X(it.x + (dx / len) * outward);
        const ly = Y(it.y + (dy / len) * outward);
        if (ly < oy + FR.t * k + 8) continue;
        const label = shortLabel(item.label, it.s > 1.3 ? 16 : 12);
        const tint = statusIconTint(item, C);
        ctx.font = `${it.s > 1.3 ? 600 : 500} ${Math.max(9, (it.s > 1.3 ? 12 : 10) * k)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = C.background;
        ctx.globalAlpha = 0.72;
        const tw = ctx.measureText(label).width;
        ctx.fillRect(lx - tw / 2 - 4, ly - 7 * k, tw + 8, 14 * k);
        ctx.globalAlpha = 1;
        ctx.fillStyle =
          item.status === "pending" ? C.mutedColor : tint;
        ctx.fillText(label, lx, ly);
      }

      const projectLabel = P.hubLabel;
      disc(X(CX), Y(HUB_CY), HUB_R * k, C.accent, 1.6);
      strokeLucideIcon(
        ctx,
        WORK_TREE_ICONS.project,
        X(CX),
        Y(HUB_CY) - (projectLabel ? 5 * k : 0),
        34 * k,
        C.accent,
        2,
      );
      if (projectLabel) {
        ctx.font = `500 ${Math.max(9, 11 * k)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = C.mutedColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(shortLabel(projectLabel, 18), X(CX), Y(HUB_CY) + 16 * k);
      }

      if (!L.reduced) {
        const cycle = mod(T, P.interval);
        const cf = (cycle / P.interval) * 66;
        const fi = Math.floor(cf);
        ctx.fillStyle = C.signal;
        ctx.font = `400 ${Math.max(6, 10 * k)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const stepNo = mod(Math.floor(T / P.interval), P.n);
        TRACKS.forEach(([ang, r0, dr, mask], ti) => {
          if (mask[fi] !== "1") return;
          const rr = r0 + dr * cf;
          const a = (ang * Math.PI) / 180;
          const h =
            Math.imul(ti + 1, 73856093) ^
            Math.imul(Math.floor(cf / 3) + 1 + stepNo * 31, 19349663);
          const ch = CHARS[(h >>> 0) % CHARS.length];
          ctx.fillText(
            ch,
            X(CX + rr * Math.cos(a)),
            Y(FOCUS_CY + rr * Math.sin(a)),
          );
        });

        const LOOP = 2 * Math.PI * HALO_R;
        const SEG = FOCUS_CY - HALO_R - (HUB_CY + HALO_R);
        const TOTAL = 2 * LOOP + 2 * SEG;
        const at = (s: number): [number, number] => {
          let ss = mod(s, TOTAL);
          if (ss < LOOP) {
            const th = Math.PI / 2 - ss / HALO_R;
            return [CX + HALO_R * Math.cos(th), HUB_CY + HALO_R * Math.sin(th)];
          }
          ss -= LOOP;
          if (ss < SEG) return [CX, HUB_CY + HALO_R + ss];
          ss -= SEG;
          if (ss < LOOP) {
            const th = -Math.PI / 2 + ss / HALO_R;
            return [
              CX + HALO_R * Math.cos(th),
              FOCUS_CY + HALO_R * Math.sin(th),
            ];
          }
          ss -= LOOP;
          return [CX, FOCUS_CY - HALO_R - ss];
        };
        const head = (cycle / P.interval) * TOTAL + 3;
        ctx.strokeStyle = C.signal;
        ctx.lineWidth = Math.max(0.8, 1.25 * k);
        ctx.lineCap = "round";
        const steps = 12;
        for (let i = 0; i < steps; i++) {
          const s0 = head - COMET_LEN + (COMET_LEN * i) / steps;
          const s1 = head - COMET_LEN + (COMET_LEN * (i + 1)) / steps;
          const u = (i + 0.5) / steps;
          ctx.globalAlpha =
            0.9 * Math.min(1, Math.sin(Math.PI * Math.min(1, u * 1.15)) * 1.6);
          const [ax, ay] = at(s0);
          const [bx, by] = at((s0 + s1) / 2);
          const [cx2, cy2] = at(s1);
          ctx.beginPath();
          ctx.moveTo(X(ax), Y(ay));
          ctx.quadraticCurveTo(
            X(2 * bx - (ax + cx2) / 2),
            Y(2 * by - (ay + cy2) / 2),
            X(cx2),
            Y(cy2),
          );
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      if (P.focusRing) {
        ctx.beginPath();
        ctx.arc(X(CX), Y(FOCUS_CY), (HALO_R + 4) * k, 0, Math.PI * 2);
        ctx.strokeStyle = C.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const now = performance.now() / 1000;
      const visible =
        typeof document === "undefined" ||
        document.visibilityState !== "hidden";
      if (L.last < 0) L.last = now;
      const dt = Math.min(0.1, Math.max(0, now - L.last));
      L.last = now;
      // Fora da aba/viewport: não anima, mas ainda pinta — senão o canvas
      // fica transparente (fundo preto) até o IO “ver” o anel de novo.
      const animate = visible && L.onscreen;
      if (animate) {
        L.T += dt;
        const P = propsRef.current;
        const T = L.T;
        const held =
          (P.pauseOnHover && L.hover) ||
          L.reduced ||
          P.controlled ||
          !P.autoplay;
        while (T >= L.nextStepAt) {
          const at = L.nextStepAt;
          L.nextStepAt += P.interval;
          const settled = L.animStart < 0 || at >= L.animStart + L.animDur;
          if (held || !settled || at - L.manualEnd < P.interval * 0.6) continue;
          L.rot0 = L.rot1;
          L.rot1 = L.rot1 + 1;
          L.animStart = at;
          L.animDur = ROT_DUR;
        }
      }
      try {
        commitActive(L.T);
        draw(L.T);
      } catch (err) {
        // Evita tela preta se um frame do canvas falhar.
        console.error("[WorkTreeWheel] draw failed", err);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [size.w, size.h, textExtra]);

  const hit = (e: PointerEvent | MouseEvent) => {
    const el = rootRef.current;
    if (!el) return null;
    const rc = el.getBoundingClientRect();
    const { k, ox, oy, dy } = layout(rc.width, rc.height);
    const px = (e.clientX - rc.left - ox) / k;
    const py = (e.clientY - rc.top - oy - dy) / k;
    if (py < FR.t) return null;
    let best: number | null = null;
    for (const it of placeItems(live.current.T)) {
      if (Math.hypot(px - it.x, py - it.y) <= DISC_R * it.s + 2) best = it.j;
    }
    return best;
  };

  const fontPx = (v: number, floor: number) => {
    const { k } = layout(size.w || BOX_W, size.h || BOX_H);
    return `${Math.max(floor, v * k).toFixed(2)}px`;
  };
  const { k, oy } = layout(size.w || BOX_W, size.h || BOX_H);

  return (
    <div
      ref={rootRef}
      className={className}
      tabIndex={0}
      role="group"
      aria-roledescription="árvore de trabalho"
      aria-label={title || "Etapas do plano"}
      onKeyDown={(e) => {
        const L = live.current;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          const t = mod(L.rot1 + 1, n);
          controlled ? onActiveChange?.(t) : goTo(t);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          const t = mod(L.rot1 - 1, n);
          controlled ? onActiveChange?.(t) : goTo(t);
        }
      }}
      onFocus={(e) => setFocusRing(e.currentTarget.matches(":focus-visible"))}
      onBlur={() => setFocusRing(false)}
      onPointerEnter={(e) => {
        live.current.hover = e.pointerType === "mouse";
      }}
      onPointerLeave={(e) => {
        live.current.hover = false;
        e.currentTarget.style.cursor = "default";
      }}
      onPointerMove={(e) => {
        e.currentTarget.style.cursor = hit(e) !== null ? "pointer" : "default";
      }}
      onClick={(e) => {
        const j = hit(e);
        if (j === null) return;
        const idx = mod(j, n);
        controlled ? onActiveChange?.(idx) : goTo(idx);
      }}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 360,
        overflow: "hidden",
        color: theme.color,
        outline: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />
      <div
        ref={textRef}
        style={{
          position: "absolute",
          left: 16,
          right: 16,
          top: oy + 31 * k,
          textAlign: "center",
          pointerEvents: "none",
        }}
      >
        {eyebrow ? (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              height: Math.max(16 * k, 13),
              fontSize: fontPx(10.6, 11),
              fontWeight: 500,
              letterSpacing: "0.08em",
              lineHeight: 1,
              color: theme.color,
              textTransform: "uppercase",
            }}
          >
            <span style={{ color: theme.mutedColor, fontWeight: 300 }}>[</span>
            <span
              style={{
                width: Math.max(3, 4 * k),
                height: Math.max(3, 4 * k),
                background: theme.accent,
                margin: `0 ${6 * k}px 0 ${7 * k}px`,
              }}
            />
            <span>{eyebrow}</span>
            <span
              style={{
                width: Math.max(3, 4 * k),
                height: Math.max(3, 4 * k),
                background: theme.accent,
                margin: `0 ${7 * k}px 0 ${6 * k}px`,
              }}
            />
            <span style={{ color: theme.mutedColor, fontWeight: 300 }}>]</span>
          </div>
        ) : null}
        {title ? (
          <h2
            style={{
              margin: 0,
              marginTop: eyebrow ? 14 * k : 0,
              fontWeight: 500,
              fontSize: fontPx(26, 17),
              lineHeight: 1.15,
              letterSpacing: "-0.02em",
              color: theme.color,
              textWrap: "balance",
            }}
          >
            {title}
          </h2>
        ) : null}
        {subtitle ? (
          <p
            style={{
              margin: "0 auto",
              marginTop: 6 * k,
              maxWidth: 440,
              fontSize: fontPx(13, 12),
              lineHeight: 1.4,
              color: theme.mutedColor,
            }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      <div
        aria-live="polite"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
        }}
      >
        {announce}
      </div>
    </div>
  );
}

export default WorkTreeWheel;
