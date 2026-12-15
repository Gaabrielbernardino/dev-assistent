/**
 * Paths Lucide (ISC) embutidos para canvas — evita import frágil de `__iconData`.
 * Fonte: lucide-react/icons (viewBox 24×24, stroke).
 */

export type LucideIconNode = [string, Record<string, string>];

export type LucideIconPayload = {
  name: string;
  node: LucideIconNode[];
};

function icon(name: string, node: LucideIconNode[]): LucideIconPayload {
  return { name, node };
}

export const LUCIDE = {
  check: icon("check", [["path", { d: "M20 6 9 17l-5-5" }]]),
  circleAlert: icon("circle-alert", [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["line", { x1: "12", x2: "12", y1: "8", y2: "12" }],
    ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16" }],
  ]),
  circleX: icon("circle-x", [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "m15 9-6 6" }],
    ["path", { d: "m9 9 6 6" }],
  ]),
  loaderCircle: icon("loader-circle", [
    ["path", { d: "M21 12a9 9 0 1 1-6.219-8.56" }],
  ]),
  lightbulb: icon("lightbulb", [
    [
      "path",
      {
        d: "M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5",
      },
    ],
    ["path", { d: "M9 18h6" }],
    ["path", { d: "M10 22h4" }],
  ]),
  listChecks: icon("list-checks", [
    ["path", { d: "m3 17 2 2 4-4" }],
    ["path", { d: "m3 7 2 2 4-4" }],
    ["path", { d: "M13 6h8" }],
    ["path", { d: "M13 12h8" }],
    ["path", { d: "M13 18h8" }],
  ]),
  shield: icon("shield", [
    [
      "path",
      {
        d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
      },
    ],
  ]),
  sparkles: icon("sparkles", [
    [
      "path",
      {
        d: "M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z",
      },
    ],
    ["path", { d: "M20 3v4" }],
    ["path", { d: "M22 5h-4" }],
    ["path", { d: "M4 17v2" }],
    ["path", { d: "M5 18H3" }],
  ]),
  chartColumn: icon("chart-column", [
    ["path", { d: "M3 3v16a2 2 0 0 0 2 2h16" }],
    ["path", { d: "M18 17V9" }],
    ["path", { d: "M13 17V5" }],
    ["path", { d: "M8 17v-3" }],
  ]),
  code2: icon("code-2", [
    ["path", { d: "m18 16 4-4-4-4" }],
    ["path", { d: "m6 8-4 4 4 4" }],
    ["path", { d: "m14.5 4-5 16" }],
  ]),
  flaskConical: icon("flask-conical", [
    [
      "path",
      {
        d: "M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2",
      },
    ],
    ["path", { d: "M6.453 15h11.094" }],
    ["path", { d: "M8.5 2h7" }],
  ]),
  rocket: icon("rocket", [
    [
      "path",
      {
        d: "M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z",
      },
    ],
    [
      "path",
      {
        d: "m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z",
      },
    ],
    ["path", { d: "M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" }],
    ["path", { d: "M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" }],
  ]),
  refreshCw: icon("refresh-cw", [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
    ["path", { d: "M21 3v5h-5" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
    ["path", { d: "M8 16H3v5" }],
  ]),
  star: icon("star", [
    [
      "path",
      {
        d: "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z",
      },
    ],
  ]),
  circle: icon("circle", [["circle", { cx: "12", cy: "12", r: "10" }]]),
} as const;

export const STAGE_LUCIDE_ICONS: LucideIconPayload[] = [
  LUCIDE.lightbulb,
  LUCIDE.listChecks,
  LUCIDE.shield,
  LUCIDE.sparkles,
  LUCIDE.chartColumn,
  LUCIDE.code2,
  LUCIDE.flaskConical,
  LUCIDE.rocket,
  LUCIDE.refreshCw,
];

/** Desenha um ícone Lucide (viewBox 24×24) centrado em (cx, cy). */
export function strokeLucideIcon(
  ctx: CanvasRenderingContext2D,
  iconData: LucideIconPayload,
  cx: number,
  cy: number,
  size: number,
  color: string,
  strokeWidth = 2,
  /** Rotação em radianos (ex.: spinner `running`). */
  rotation = 0,
) {
  if (!iconData?.node?.length || !Number.isFinite(size) || size <= 0) return;

  ctx.save();
  ctx.translate(cx, cy);
  if (rotation) ctx.rotate(rotation);
  ctx.translate(-size / 2, -size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const entry of iconData.node) {
    if (!entry || entry.length < 2) continue;
    const [tag, attrs] = entry;
    if (!attrs) continue;

    try {
      if (tag === "path" && attrs.d) {
        ctx.stroke(new Path2D(attrs.d));
        continue;
      }
      if (tag === "circle") {
        ctx.beginPath();
        ctx.arc(
          Number(attrs.cx),
          Number(attrs.cy),
          Number(attrs.r),
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        continue;
      }
      if (tag === "line") {
        ctx.beginPath();
        ctx.moveTo(Number(attrs.x1), Number(attrs.y1));
        ctx.lineTo(Number(attrs.x2), Number(attrs.y2));
        ctx.stroke();
        continue;
      }
      if (tag === "polyline" || tag === "polygon") {
        const pts = String(attrs.points ?? "")
          .trim()
          .split(/[\s,]+/)
          .map(Number)
          .filter((n) => !Number.isNaN(n));
        if (pts.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) {
          ctx.lineTo(pts[i], pts[i + 1]);
        }
        if (tag === "polygon") ctx.closePath();
        ctx.stroke();
      }
    } catch {
      // ícone inválido — ignora nó
    }
  }
  ctx.restore();
}
