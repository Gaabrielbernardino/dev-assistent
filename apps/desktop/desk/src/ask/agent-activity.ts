import type { OrderAgentProgress } from "@/lib/api";

/**
 * Classifica e acumula os sinais REAIS do agente (`order.agentProgress`)
 * para o painel de execução. Nada aqui é simulado: cada entrada nasce de um
 * snapshot de progresso devolvido pela API.
 */

export type ActivityKind =
  | "boot"
  | "thinking"
  | "tool"
  | "writing"
  | "waiting"
  | "user"
  | "error";

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  boot: "Iniciando",
  thinking: "Pensando",
  tool: "Ferramenta",
  writing: "Escrevendo",
  waiting: "Aguardando saída",
  user: "Aguardando você",
  error: "Erro",
};

// toolName igual ao id do backend não é ferramenta — é o próprio CLI.
const BACKEND_TOOL_IDS = new Set([
  "cursor",
  "antigravity",
  "claude-code",
  "claude",
  "codex",
  "ollama",
  "background",
]);

export function classifyActivity(
  progress: Pick<OrderAgentProgress, "phase" | "detail" | "toolName">,
): ActivityKind {
  const phase = progress.phase ?? "";
  const detail = progress.detail ?? "";
  const tool = (progress.toolName ?? "").toLowerCase();

  if (
    tool === "user-action" ||
    /ação do usuário|navegador|conclua no navegador|aguardando você:/i.test(
      phase,
    )
  ) {
    return "user";
  }
  if (/falhou|erro|error|tempo esgotado|interrompendo/i.test(phase)) {
    return "error";
  }
  if (/iniciando|preparando|sessão iniciada|turno iniciado/i.test(phase)) {
    return "boot";
  }
  if (
    /respondendo|escrevendo|editando|removendo/i.test(phase) ||
    tool === "write" ||
    tool === "edit" ||
    tool === "notebookedit" ||
    tool === "strreplace" ||
    tool === "search_replace" ||
    tool === "delete_file" ||
    tool === "delete"
  ) {
    return "writing";
  }
  if (
    /ainda sem saída|sem novos sinais|último sinal|aprovação interativa|sem TTY/i.test(
      `${phase} ${detail}`,
    )
  ) {
    return "waiting";
  }
  if (tool && !BACKEND_TOOL_IDS.has(tool)) return "tool";
  return "thinking";
}

// Tokens que parecem caminho/arquivo (src/a.ts, C:\x\y, foo.tsx).
const PATH_TOKEN = /(?:[A-Za-z]:)?[\w.@~-]*[\\/][^\s·,;]*|\b[\w-]+\.[a-z0-9]{1,5}\b/gi;
const HEADER_MAX = 88;
/** Detail operacional (silêncio/aprovação) — mostra no header para não parecer travado. */
const STATUS_DETAIL_RE =
  /ainda sem|sem novos|aguardando|aprovação|headless|interrompendo|último sinal|modelo \/ indexação/i;

/**
 * Status curto e seguro para o cabeçalho: fase do agente (+ detail operacional),
 * sem JSON bruto e sem caminhos de arquivo (que quebram a linha da UI).
 */
export function headerStatus(
  progress: Pick<OrderAgentProgress, "phase" | "detail" | "toolName"> | null | undefined,
  fallback = "Agente em execução…",
): string {
  if (!progress?.phase) return fallback;
  const kind = classifyActivity(progress);
  let phase = progress.phase.trim();
  // Fase de stderr vem como "Label: <linha crua>" — fica só o label.
  if (phase.includes("{") || phase.includes("\"")) {
    phase = phase.split(/[:{]/)[0]?.trim() ?? "";
  }
  phase = phase
    .replace(PATH_TOKEN, "")
    .replace(/\s*[:·—-]\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!phase) phase = fallback;

  const detail = progress.detail?.trim() ?? "";
  if (
    detail &&
    STATUS_DETAIL_RE.test(detail) &&
    !phase.toLowerCase().includes(detail.toLowerCase().slice(0, 24))
  ) {
    const safeDetail = detail
      .replace(PATH_TOKEN, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 48);
    if (safeDetail) phase = `${phase} — ${safeDetail}`;
  }

  if (phase.length > HEADER_MAX) phase = `${phase.slice(0, HEADER_MAX - 1).trimEnd()}…`;

  const label = ACTIVITY_LABEL[kind];
  return phase.toLowerCase().includes(label.toLowerCase())
    ? phase
    : `${phase} · ${label}`;
}

export type ActivityEntry = {
  id: string;
  kind: ActivityKind;
  phase: string;
  detail: string | null;
  toolName: string | null;
  at: string;
};

export const MAX_ACTIVITY_ENTRIES = 30;

const FILE_DETAIL_RE =
  /(?:^|[\s·])((?:[\w.@~-]+[\\/])+[\w.@~-]+\.[a-z0-9]{1,8}|[\w.-]+\.[a-z0-9]{1,8})$/i;
/** Detail de heartbeat/status — não é path (ex.: "último arquivo/ferramenta há 21s"). */
const NON_PATH_DETAIL_RE =
  /ainda sem|sem novos|aguardando|aprovação|headless|interrompendo|último sinal|modelo \/ indexação|último arquivo\/ferramenta|pode demorar/i;
const WRITE_TOOLS = new Set([
  "write",
  "edit",
  "notebookedit",
  "strreplace",
  "search_replace",
  "delete_file",
  "delete",
]);
const READ_TOOLS = new Set([
  "read",
  "read_file",
  "grep",
  "glob",
  "glob_file_search",
  "list_dir",
  "ls",
  "codebase_search",
]);

function pathFromActivityDetail(detail: string): string | null {
  const trimmed = detail.trim();
  if (!trimmed || trimmed.length > 180) return null;
  if (NON_PATH_DETAIL_RE.test(trimmed)) return null;
  if (/[{}"']/.test(trimmed)) return null;
  const fromDetail = FILE_DETAIL_RE.exec(trimmed)?.[1] ?? "";
  if (fromDetail) return fromDetail;
  // Só aceita o detail inteiro se parecer um path real (tem extensão).
  if (
    (trimmed.includes("/") || trimmed.includes("\\")) &&
    /\.[a-z0-9]{1,8}$/i.test(trimmed) &&
    !/\s/.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Arquivos citados no log de atividade.
 * `writing: true` = edit/write/delete; leituras ficam com `writing: false`.
 */
export function touchedFilesFromActivity(
  log: ActivityEntry[],
  limit = 8,
): { path: string; writing: boolean }[] {
  const seen = new Map<string, boolean>();
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const entry = log[i];
    if (!entry) continue;
    const detail = entry.detail?.trim() ?? "";
    const path = pathFromActivityDetail(detail);
    if (!path) continue;
    const tool = (entry.toolName ?? "").toLowerCase();
    // Leituras explícitas nunca contam como escrita no painel de arquivos.
    if (READ_TOOLS.has(tool) || /lendo arquivo/i.test(entry.phase)) {
      const prev = seen.get(path);
      if (prev === undefined) seen.set(path, false);
      if (seen.size >= limit * 2) break;
      continue;
    }
    const writing =
      entry.kind === "writing" ||
      WRITE_TOOLS.has(tool) ||
      /editando|escrevendo|removendo/i.test(entry.phase);
    const prev = seen.get(path);
    if (prev === undefined || (!prev && writing)) {
      seen.set(path, writing);
    }
    if (seen.size >= limit * 2) break;
  }
  return Array.from(seen.entries())
    .slice(0, limit)
    .map(([path, writing]) => ({ path, writing }));
}

/**
 * Adiciona o snapshot atual ao log se ele trouxer algo novo (fase ou
 * ferramenta diferente). Mudanças só de `detail` (ex.: streaming de texto)
 * atualizam a entrada mais recente em vez de criar outra.
 */
export function appendActivity(
  log: ActivityEntry[],
  progress: OrderAgentProgress | null | undefined,
): ActivityEntry[] {
  if (!progress?.phase) return log;
  const last = log[log.length - 1];
  const kind = classifyActivity(progress);

  if (
    last &&
    last.phase === progress.phase &&
    last.toolName === (progress.toolName ?? null)
  ) {
    if (last.detail === (progress.detail ?? null) && last.at === progress.lastEventAt) {
      return log;
    }
    const updated: ActivityEntry = {
      ...last,
      kind,
      detail: progress.detail ?? null,
      at: progress.lastEventAt,
    };
    return [...log.slice(0, -1), updated];
  }

  const entry: ActivityEntry = {
    id: `${progress.lastEventAt}-${progress.eventCount}-${log.length}`,
    kind,
    phase: progress.phase,
    detail: progress.detail ?? null,
    toolName: progress.toolName ?? null,
    at: progress.lastEventAt,
  };
  const next = [...log, entry];
  return next.length > MAX_ACTIVITY_ENTRIES
    ? next.slice(next.length - MAX_ACTIVITY_ENTRIES)
    : next;
}
