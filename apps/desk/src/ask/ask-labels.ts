import type { Order } from "@/lib/api";

export function statusLabel(status: Order["status"]) {
  switch (status) {
    case "accepted_stub":
      return "Sem execução";
    case "needs_confirmation":
      return "Confirmar";
    case "running":
      return "Em execução";
    case "done":
      return "Concluído";
    case "failed":
      return "Falhou";
    case "cancelled":
      return "Parado";
    case "undone":
      return "Desfeito";
    case "rejected":
      return "Recusado";
    case "error":
      return "Erro";
    default:
      return status;
  }
}

export function executionStateLabel(
  state: Order["executionState"] | null | undefined,
) {
  switch (state) {
    case "processing":
      return "Processando";
    case "waiting_confirmation":
      return "Aguardando confirmação";
    case "retrying":
      return "Tentando de novo";
    case "running":
      return "Em execução";
    case "finished":
      return "Finalizado";
    case "idle":
      return "Inativo";
    default:
      return null;
  }
}

export function intentLabel(intent: string | null) {
  if (!intent) return "—";
  const map: Record<string, string> = {
    review: "revisão",
    implement: "implementação",
    question: "consulta",
    commit: "commit",
    push: "push",
    merge: "merge",
    delete: "exclusão",
    deploy: "deploy",
    unknown: "indefinida",
  };
  return map[intent] ?? intent;
}

export function shortTime(iso: string) {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "sem-data";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Sem data";

  const today = new Date();
  const startToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (startToday.getTime() - startThat.getTime()) / 86_400_000,
  );

  if (diffDays === 0) return "Hoje";
  if (diffDays === 1) return "Ontem";

  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(d);
}

export function groupOrdersByDay(orders: Order[]): {
  key: string;
  label: string;
  items: Order[];
}[] {
  const map = new Map<string, Order[]>();
  // Mais recente → menos recente
  const newestFirst = [...orders].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  for (const item of newestFirst) {
    const key = dayKey(item.createdAt);
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }

  // Dias também do mais recente ao mais antigo (Map preserva ordem de inserção)
  return Array.from(map.entries()).map(([key, items]) => ({
    key,
    label: dayLabel(items[0]?.createdAt ?? key),
    items,
  }));
}

export type QueueBucket = "attention" | "running" | "recent" | "archive";

export function bucketFor(order: Order): QueueBucket {
  if (order.status === "needs_confirmation") return "attention";
  if (order.status === "running") return "running";
  if (order.status === "done") return "recent";
  return "archive";
}

export const BUCKET_META: Record<
  QueueBucket,
  { title: string; hint: string }
> = {
  attention: {
    title: "Precisa de você",
    hint: "Confirmação ou decisão pendente",
  },
  running: {
    title: "Em execução",
    hint: "Agente Cursor trabalhando agora",
  },
  recent: {
    title: "Concluídos",
    hint: "Últimos resultados prontos",
  },
  archive: {
    title: "Arquivo",
    hint: "Parados, falhas e stubs",
  },
};

export function statusTone(status: Order["status"]): string {
  switch (status) {
    case "needs_confirmation":
      return "bg-fg/8 text-fg";
    case "running":
      return "bg-accent/18 text-success";
    case "done":
      return "bg-success/11 text-success";
    case "failed":
    case "error":
      return "bg-danger/10 text-danger";
    case "rejected":
      return "bg-danger/8 text-danger/88";
    case "cancelled":
      return "bg-fg/5 text-fg/55";
    default:
      return "bg-fg/5 text-fg/65";
  }
}
