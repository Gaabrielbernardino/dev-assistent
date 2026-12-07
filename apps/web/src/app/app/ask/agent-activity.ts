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
  "background",
]);

export function classifyActivity(
  progress: Pick<OrderAgentProgress, "phase" | "detail" | "toolName">,
): ActivityKind {
  const phase = progress.phase ?? "";
  const detail = progress.detail ?? "";
  const tool = (progress.toolName ?? "").toLowerCase();

  if (tool === "user-action" || /ação do usuário|navegador/i.test(phase)) {
    return "user";
  }
  if (/falhou|erro|error|tempo esgotado|interrompendo/i.test(phase)) {
    return "error";
  }
  if (/iniciando|preparando|sessão iniciada|turno iniciado/i.test(phase)) {
    return "boot";
  }
  if (/respondendo|escrevendo/i.test(phase)) return "writing";
  if (/ainda sem saída/i.test(detail)) return "waiting";
  if (tool && !BACKEND_TOOL_IDS.has(tool)) return "tool";
  return "thinking";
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
