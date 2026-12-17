import type { BuildGoal, Order } from "@/lib/api";

export function sourceLabel(source: Order["source"] | undefined): string {
  if (source === "voice") return "voz";
  if (source === "device") return "dispositivo";
  return "texto";
}

/** Plano em uso real nesta sessão — não conta objetivo órfão com passo “rodando” e pedidos já feitos. */
export function isBuildGoalInActiveUse(goal: BuildGoal, sessionOrders: Order[]): boolean {
  if (goal.status === "awaiting_plan_confirmation") return true;
  if (goal.status !== "active") return false;
  const byId = new Map(sessionOrders.map((order) => [order.id, order]));
  return goal.steps.some((step) => {
    if (step.status !== "running" && step.status !== "needs_confirmation") {
      return false;
    }
    if (step.orderIds.length === 0) return true;
    return step.orderIds.some((id) => {
      const order = byId.get(id);
      // Pedido ainda não chegou no histórico (advance / continuidade) — conta como vivo.
      if (!order) return true;
      return (
        order.status === "running" ||
        order.status === "needs_confirmation" ||
        order.status === "accepted_stub"
      );
    });
  });
}

const OPEN_PROJECT_TABS_KEY = "desk.openProjectTabs";
const PROJECT_TAB_MEMORY_KEY = "desk.projectTabMemory";

export type ProjectTabMemory = {
  workSessionId: string | null;
  orderId: string | null;
  buildOpen: boolean;
  buildFocusId: string | null;
  selectedDiffPath: string | null;
  conflictOpen: boolean;
  conflictPath: string | null;
  selectedProjectFile: string | null;
  openProjectFiles: string[];
  showProjectBootstrap: boolean;
};

export function normalizeOpenProjectFiles(
  paths: unknown,
  active: string | null,
): string[] {
  const list = Array.isArray(paths)
    ? paths.filter(
        (item): item is string =>
          typeof item === "string" && Boolean(item.trim()),
      )
    : [];
  const normalized = list.map((item) => item.replace(/\\/g, "/"));
  if (active && !normalized.includes(active)) {
    return [...normalized, active];
  }
  return normalized;
}

export function readOpenProjectTabs(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_PROJECT_TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      .map((item) => item.trim());
  } catch {
    return [];
  }
}

export function writeOpenProjectTabs(slugs: string[]) {
  try {
    localStorage.setItem(OPEN_PROJECT_TABS_KEY, JSON.stringify(slugs));
  } catch {
    // ignore quota / private mode
  }
}

export function readProjectTabMemories(): Record<string, ProjectTabMemory> {
  try {
    const raw = sessionStorage.getItem(PROJECT_TAB_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, ProjectTabMemory>;
  } catch {
    return {};
  }
}

export function writeProjectTabMemories(map: Record<string, ProjectTabMemory>) {
  try {
    sessionStorage.setItem(PROJECT_TAB_MEMORY_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode
  }
}

function subAgentsSignature(order: Order): string {
  return (order.subAgents ?? [])
    .map((run) => `${run.subOrderId}:${run.status}:${run.finishedAt ?? ""}`)
    .join("|");
}

/** Campos que mudam durante a execução; se nenhum mudou, o poll é ignorado. */
export function orderSnapshotChanged(a: Order, b: Order): boolean {
  const pa = a.agentProgress;
  const pb = b.agentProgress;
  return (
    a.status !== b.status ||
    subAgentsSignature(a) !== subAgentsSignature(b) ||
    a.updatedAt !== b.updatedAt ||
    a.executionState !== b.executionState ||
    (pa?.eventCount ?? -1) !== (pb?.eventCount ?? -1) ||
    (pa?.lastEventAt ?? null) !== (pb?.lastEventAt ?? null) ||
    (pa?.phase ?? null) !== (pb?.phase ?? null) ||
    (pa?.detail ?? null) !== (pb?.detail ?? null) ||
    (pa?.toolName ?? null) !== (pb?.toolName ?? null) ||
    (pa?.assistantText ?? null) !== (pb?.assistantText ?? null)
  );
}


export function orderNeedsCommitMessage(current: Order | null | undefined): boolean {
  if (!current) return false;
  // A API propõe a mensagem sempre que a mesa vai rodar o commit; sem
  // `commitMessage` não há o que exigir (ex.: commit feito pelo agente).
  return Boolean(current.commitMessage?.trim());
}
