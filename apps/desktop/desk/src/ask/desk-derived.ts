import type { DeskSession, Order } from "@/lib/api";
import { headerStatus } from "./agent-activity";
import { bucketFor } from "./ask-labels";
import type { MascotMood } from "./animated-mascot";

/** Frase de status do cabeçalho da mesa. */
export function computeStageHint(busy: boolean, order: Order | null): string {
  if (busy) {
    return "Agente ocupado — processando sua solicitação…";
  }
  if (order?.status === "running") {
    // Só a fase/status do agente — nunca `detail` (arquivos, JSON bruto).
    return headerStatus(order.agentProgress);
  }
  if (order?.status === "accepted_stub" && order.queuedAt) {
    return "Na fila — começa sozinha quando o projeto ficar livre.";
  }
  if (order?.status === "needs_confirmation") {
    return (
      order.confirmationPrompt?.trim() ||
      "Agente aguardando sua confirmação para seguir."
    );
  }
  if (order?.status === "failed" || order?.status === "error") {
    return (
      order.agentSummary?.trim() ||
      order.message?.trim() ||
      "Agente falhou — tente de novo ou ajuste a solicitação."
    );
  }
  if (order?.status === "cancelled") {
    return (
      order.agentSummary?.trim() ||
      "Agente parado — pronto para uma nova solicitação."
    );
  }
  if (order?.status === "rejected") {
    return "Solicitação recusada — agente pronto para outra solicitação.";
  }
  if (order?.status === "undone") {
    return "Alterações desfeitas — agente pronto.";
  }
  if (order?.status === "done") {
    return "Agente pronto — solicitação concluída.";
  }
  if (!order) {
    return "Agente pronto — digite ou anexe um arquivo.";
  }
  return "Agente pronto.";
}

export function computeMascotMood(
  busy: boolean,
  order: Order | null,
): MascotMood {
  if (busy || order?.status === "running") return "working";
  if (order?.status === "needs_confirmation") return "attention";
  if (order?.status === "failed" || order?.status === "error") return "error";
  if (order?.status === "done") return "done";
  return "idle";
}

export function statusDotClassFor(mood: MascotMood): string {
  switch (mood) {
    case "working":
      return "bg-accent run-pulse";
    case "listening":
      return "bg-accent";
    case "attention":
      return "bg-warning";
    case "error":
      return "bg-danger";
    default:
      return "bg-success";
  }
}

export function canRetryOrder(order: Order | null): boolean {
  return (
    order?.status === "failed" ||
    order?.status === "error" ||
    order?.status === "cancelled" ||
    order?.status === "rejected"
  );
}

/** Fila visível: restringe ao projeto/sessão ativos (sessão ativa > URL atrasada). */
export function filterQueueForContext(
  history: Order[],
  fromUrl: { projeto?: string | null; sessao?: string | null },
  session: DeskSession | null,
): Order[] {
  const projectSlug = session?.active
    ? (session.activeProjectSlug ?? undefined)
    : (fromUrl.projeto ?? session?.activeProjectSlug ?? undefined);
  const workSessionId = session?.active
    ? (session.activeWorkSessionId ?? undefined)
    : (fromUrl.sessao ?? session?.activeWorkSessionId ?? undefined);
  return history.filter((item) => {
    if (projectSlug && item.projectSlug !== projectSlug) {
      return false;
    }
    if (
      workSessionId &&
      item.workSessionId &&
      item.workSessionId !== workSessionId
    ) {
      return false;
    }
    return true;
  });
}

/** Uma passada só pelo histórico para os dois contadores do cabeçalho. */
export function countHistoryBuckets(history: Order[]): {
  attention: number;
  running: number;
} {
  let attention = 0;
  let running = 0;
  for (const item of history) {
    const bucket = bucketFor(item);
    if (bucket === "attention") attention += 1;
    else if (bucket === "running") running += 1;
  }
  return { attention, running };
}
