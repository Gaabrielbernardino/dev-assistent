import * as React from "react";

/**
 * Glass Folder — pasta em objeto (painel + vidro fosco).
 * Adaptado para Vite/desk; inclui `icon` e `onSelect` para o onboarding.
 */

export type ArtPreset = "aurora" | "ember" | "dusk" | "glacier" | "verdant";

export type ArtRecipe = {
  style: "marble" | "streak";
  colors: string[];
};

export type FolderArt = ArtPreset | ArtRecipe | "none";

export type FolderFile = {
  name: string;
  meta?: string;
};

export type GlassFolderProps = {
  label?: string;
  meta?: string;
  tone?: "light" | "dark";
  art?: FolderArt;
  icon?: React.ReactNode;
  files?: FolderFile[];
  action?: "add" | "more" | "none";
  labelPlacement?: "bottom-left" | "top-left" | "top-right";
  /** Clique na pasta dispara ação (não abre o leque). */
  onSelect?: () => void;
  width?: number;
  appear?: boolean;
  appearDelay?: number;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
};

/** Paletas alinhadas aos tokens do desk (slate + accent azul + glows). */
export const ART_PRESETS: Record<ArtPreset, ArtRecipe> = {
  // glow azul da mesa
  aurora: {
    style: "streak",
    colors: ["#0c0d10", "#12151c", "#1a2740", "#0d74ce", "#70b8ff", "#c2e5ff"],
  },
  // pasta local — azul accent
  ember: {
    style: "marble",
    colors: ["#0c0d10", "#10141c", "#163056", "#0d74ce", "#4d9be8", "#a8d4ff"],
  },
  // coral suave do canvas-glow
  dusk: {
    style: "marble",
    colors: ["#0c0d10", "#1a1214", "#3a2228", "#ce2c31", "#ff9592", "#ffd0c8"],
  },
  // projeto vazio — slate neutro
  glacier: {
    style: "streak",
    colors: ["#0c0d10", "#14161c", "#2a2e38", "#60646c", "#a8adb6", "#e8eaef"],
  },
  // git — success/teal
  verdant: {
    style: "marble",
    colors: ["#0c0d10", "#0e1614", "#1a3a2e", "#218358", "#3dd68c", "#b8f0d4"],
  },
};

const W = 340;
const H = 272;
const HEADROOM = 54;
const FRONT_TOP = 74;
const FRONT_H = H - FRONT_TOP;

const BACK_PATH =
  "M0 56A22 22 0 0 1 22 34L146 34C170 34 172 0 198 0L318 0A22 22 0 0 1 340 22L340 250A22 22 0 0 1 318 272L22 272A22 22 0 0 1 0 250Z";
const FRONT_PATH =
  "M0 22A22 22 0 0 1 22 0L118 0C144 0 146 32 172 32L318 32A22 22 0 0 1 340 54L340 " +
  (FRONT_H - 22) +
  "A22 22 0 0 1 318 " +
  FRONT_H +
  "L22 " +
  FRONT_H +
  "A22 22 0 0 1 0 " +
  (FRONT_H - 22) +
  "Z";

function recipeOf(art: ArtPreset | ArtRecipe): ArtRecipe {
  return typeof art === "string" ? ART_PRESETS[art] : art;
}

function artBackground(art: FolderArt): string | undefined {
  if (art === "none") return undefined;
  const recipe = recipeOf(art);
  const c = recipe.colors;
  if (recipe.style === "streak") {
    return `linear-gradient(115deg, ${c[0]} 0%, ${c[1]} 18%, ${c[2]} 36%, ${c[3] ?? c[2]} 55%, ${c[4] ?? c[1]} 78%, ${c[5] ?? c[0]} 100%)`;
  }
  return `
    radial-gradient(120% 90% at 12% 18%, ${c[4] ?? c[1]} 0%, transparent 55%),
    radial-gradient(90% 80% at 88% 22%, ${c[2]} 0%, transparent 50%),
    radial-gradient(100% 90% at 50% 100%, ${c[3] ?? c[0]} 0%, transparent 55%),
    linear-gradient(160deg, ${c[0]} 0%, ${c[1]} 40%, ${c[c.length - 1]} 100%)
  `;
}

export function GlassFolder({
  label = "Pasta",
  meta,
  tone = "dark",
  art = "aurora",
  icon,
  files = [],
  action = "none",
  labelPlacement = "bottom-left",
  onSelect,
  width = 220,
  appear = true,
  appearDelay = 0,
  className,
  style,
  disabled = false,
}: GlassFolderProps) {
  const uid = React.useId().replace(/:/g, "");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [entered, setEntered] = React.useState(!appear);
  const [hover, setHover] = React.useState(false);

  const k = width / W;
  const metaLine = meta ?? `${files.length} ${files.length === 1 ? "item" : "itens"}`;
  const bg = artBackground(art);
  const visible = files.slice(-3);

  React.useEffect(() => {
    if (!appear) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setEntered(true);
      return;
    }
    let t = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        t = window.setTimeout(() => setEntered(true), appearDelay);
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearTimeout(t);
    };
  }, [appear, appearDelay]);

  React.useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let raf = 0;
    let px = 0;
    let py = 0;
    const write = () => {
      raf = 0;
      el.style.setProperty("--gf-px", px.toFixed(3));
      el.style.setProperty("--gf-py", py.toFixed(3));
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      px = ((e.clientX - r.left) / r.width) * 2 - 1;
      py = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(write);
    };
    const leave = () => {
      px = 0;
      py = 0;
      if (!raf) raf = requestAnimationFrame(write);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={"gf-root" + (className ? ` ${className}` : "")}
      data-tone={tone}
      data-entered={entered || undefined}
      data-place={labelPlacement}
      data-hover={hover || undefined}
      data-disabled={disabled || undefined}
      style={{ width, height: (H + HEADROOM) * k, ...style }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <style>{GF_CSS}</style>
      <div
        className="gf-stage"
        style={{ transform: `translateY(${HEADROOM * k}px) scale(${k})` }}
      >
        <div className="gf-tilt">
          <div className="gf-shadow" aria-hidden />

          <div
            className="gf-back"
            style={{ clipPath: `path('${BACK_PATH}')` }}
            aria-hidden
          >
            {bg ? (
              <div className="gf-art" style={{ background: bg }} />
            ) : null}
            <div className="gf-back-sheen" />
          </div>
          <svg
            className="gf-rim gf-back-rim"
            viewBox={`0 0 ${W} ${H}`}
            aria-hidden
          >
            <path d={BACK_PATH} />
          </svg>

          <div
            className="gf-front"
            style={{ clipPath: `path('${FRONT_PATH}')` }}
          >
            <div className="gf-tint" aria-hidden />
            <div className="gf-spec" aria-hidden />
            <svg
              className="gf-rim gf-front-rim"
              viewBox={`0 0 ${W} ${FRONT_H}`}
              aria-hidden
            >
              <defs>
                <linearGradient id={`gf-rim-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
                  <stop offset="0.35" stopColor="#fff" stopOpacity="0.35" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
                </linearGradient>
              </defs>
              <path d={FRONT_PATH} stroke={`url(#gf-rim-${uid})`} />
            </svg>
            <button
              type="button"
              className="gf-hit"
              disabled={disabled}
              aria-label={label}
              onClick={() => {
                if (!disabled) onSelect?.();
              }}
            />
            <div className="gf-label">
              {icon ? <span className="gf-icon">{icon}</span> : null}
              <span className="gf-title">{label}</span>
              <span className="gf-meta">{metaLine}</span>
            </div>
          </div>

          <div className="gf-files" aria-hidden>
            {visible.map((file, index) => (
              <div
                key={`${file.name}-${index}`}
                className="gf-sheet"
                style={
                  {
                    "--gf-i": index,
                    zIndex: index + 1,
                  } as React.CSSProperties
                }
              >
                <span className="gf-lines">
                  <i style={{ width: "86%" }} />
                  <i style={{ width: "72%" }} />
                  <i style={{ width: "58%" }} />
                </span>
              </div>
            ))}
          </div>

          {action !== "none" ? (
            <span className="gf-key gf-key--more" aria-hidden>
              <svg className="gf-glyph" viewBox="0 0 30 12">
                <rect x="1" y="1.5" width="8" height="9" rx="3.4" />
                <rect x="11" y="1.5" width="8" height="9" rx="3.4" />
                <rect x="21" y="1.5" width="8" height="9" rx="3.4" />
              </svg>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default GlassFolder;

const GF_CSS = `
.gf-root {
  --gf-px: 0;
  --gf-py: 0;
  --gf-ease: cubic-bezier(.2, .8, .2, 1);
  --gf-spring: cubic-bezier(.34, 1.36, .5, 1);
  --gf-hinge: 0deg;
  --gf-lift: 42px;
  --gf-ink: #141416;
  --gf-ink-soft: rgba(20, 20, 22, .55);
  position: relative;
  display: inline-block;
  flex: none;
  vertical-align: top;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  isolation: isolate;
}
.gf-root[data-tone="dark"] { --gf-ink: #f5f5f7; --gf-ink-soft: rgba(245, 245, 247, .58); }
.gf-root[data-hover], .gf-root:focus-within { --gf-hinge: -11deg; --gf-lift: -28px; }
.gf-root[data-disabled] { opacity: .45; pointer-events: none; }

.gf-stage {
  position: absolute;
  left: 0;
  top: 0;
  width: 340px;
  height: 272px;
  transform-origin: 0 0;
}
.gf-tilt {
  position: absolute;
  inset: 0;
  transform: perspective(1400px) rotateX(calc(var(--gf-py) * -3deg)) rotateY(calc(var(--gf-px) * 4deg));
  transition: transform .9s var(--gf-ease);
}

.gf-shadow {
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: -6px;
  height: 60px;
  border-radius: 40px;
  background: rgba(0, 0, 0, .55);
  filter: blur(22px);
  transform: translateX(calc(var(--gf-px) * -8px));
  transition: transform .9s var(--gf-ease), opacity .9s var(--gf-ease);
}

.gf-back {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: linear-gradient(180deg, #2a2a2e 0%, #121214 100%);
}
.gf-art {
  position: absolute;
  left: -12px;
  top: -12px;
  width: calc(100% + 24px);
  height: calc(100% + 24px);
  transform: translate(calc(var(--gf-px) * -7px), calc(var(--gf-py) * -6px)) scale(1.02);
  transition: transform 1.1s var(--gf-ease);
}
.gf-back-sheen {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, .18) 0%, rgba(255, 255, 255, 0) 22%),
    radial-gradient(120% 80% at 80% 0%, rgba(255, 255, 255, .12), transparent 60%);
  pointer-events: none;
}

.gf-rim {
  position: absolute;
  left: 0;
  top: 0;
  overflow: visible;
  pointer-events: none;
  fill: none;
}
.gf-back-rim { width: 340px; height: 272px; }
.gf-back-rim path { stroke: rgba(255, 255, 255, .16); stroke-width: 1; }

.gf-files {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  clip-path: inset(-120px -40px 10px -40px);
}
.gf-sheet {
  position: absolute;
  left: 40px;
  top: 100px;
  width: 260px;
  height: 160px;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(180deg, #2c2c30 0%, #1c1c1f 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .14),
    0 0 0 .5px rgba(255, 255, 255, .08),
    0 12px 28px -8px rgba(0, 0, 0, .7);
  transform-origin: 50% 100%;
  transform: translateY(calc(var(--gf-lift) + var(--gf-i) * -12px)) rotate(calc((var(--gf-i) - 1) * 2deg));
  transition: transform .75s var(--gf-spring);
}
.gf-lines {
  position: absolute;
  left: 14px;
  right: 14px;
  top: 36px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.gf-lines i {
  display: block;
  height: 5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, .1);
}

.gf-front {
  position: absolute;
  left: 0;
  top: 74px;
  width: 340px;
  height: 198px;
  z-index: 10;
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
  backdrop-filter: blur(22px) saturate(1.5);
  transform-origin: 50% 100%;
  transform: perspective(760px) rotateX(var(--gf-hinge));
  transition: transform .8s var(--gf-spring), opacity 1s var(--gf-ease), translate 1s var(--gf-ease);
}
.gf-tint {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(18, 18, 20, .18) 0%, rgba(14, 14, 16, .62) 46%, rgba(8, 8, 10, .94) 100%);
}
.gf-spec {
  position: absolute;
  inset: 0;
  background: radial-gradient(260px 200px at calc(50% + var(--gf-px) * 46%) calc(30% + var(--gf-py) * 40%), rgba(255, 255, 255, .35), transparent 70%);
  mix-blend-mode: screen;
  opacity: .16;
  pointer-events: none;
}
.gf-front-rim { width: 340px; height: 198px; }
.gf-front-rim path { stroke-width: 2.4; }

.gf-hit {
  all: unset;
  position: absolute;
  inset: 0;
  z-index: 1;
  cursor: pointer;
}
.gf-hit:focus-visible ~ .gf-label .gf-title {
  text-decoration: underline;
  text-underline-offset: 4px;
}

.gf-label {
  position: absolute;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-width: 250px;
  pointer-events: none;
  color: var(--gf-ink);
}
.gf-root[data-place="bottom-left"] .gf-label { left: 28px; bottom: 32px; }
.gf-root[data-place="top-left"] .gf-label { left: 28px; top: 34px; }
.gf-root[data-place="top-right"] .gf-label { right: 32px; top: 52px; }
.gf-icon {
  display: inline-flex;
  margin-bottom: 6px;
  color: var(--gf-ink);
  opacity: .95;
}
.gf-icon svg { width: 40px; height: 40px; stroke-width: 1.85; }
.gf-title {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.12;
  letter-spacing: -.018em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gf-meta {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 16px;
  letter-spacing: .03em;
  color: var(--gf-ink-soft);
  white-space: nowrap;
}

.gf-key {
  position: absolute;
  right: 22px;
  bottom: 22px;
  z-index: 12;
  width: 48px;
  height: 48px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  color: #f5f5f7;
  background: linear-gradient(180deg, rgba(255,255,255,.16), rgba(255,255,255,.06));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 0 0 1px rgba(255,255,255,.1);
  pointer-events: none;
}
.gf-glyph { width: 26px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.7; }

.gf-root:not([data-entered]) .gf-back,
.gf-root:not([data-entered]) .gf-back-rim { translate: 0 22px; opacity: 0; }
.gf-root:not([data-entered]) .gf-sheet { translate: 0 -80px; opacity: 0; }
.gf-root:not([data-entered]) .gf-front { translate: 0 46px; opacity: 0; }
.gf-root:not([data-entered]) .gf-shadow { opacity: 0; }
.gf-back, .gf-back-rim, .gf-sheet, .gf-front, .gf-shadow {
  transition: translate 1s var(--gf-ease), opacity .9s var(--gf-ease), transform .8s var(--gf-spring);
}

@media (prefers-reduced-motion: reduce) {
  .gf-root *, .gf-root *::before, .gf-root *::after {
    transition-duration: 0s !important;
    animation: none !important;
  }
  .gf-tilt { transform: none; }
}
`;
