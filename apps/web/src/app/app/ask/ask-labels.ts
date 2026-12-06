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
      return "bg-[#111]/08 text-[var(--ink)]";
    case "running":
      return "bg-[#1ad4c5]/18 text-[#0b6f66]";
    case "done":
      return "bg-[#0d7a5f]/11 text-[#0a5c47]";
    case "failed":
    case "error":
      return "bg-[#b42318]/10 text-[#8a1c14]";
    case "rejected":
      return "bg-[#8a1c14]/08 text-[#7a1812]/88";
    case "cancelled":
      return "bg-[#111]/05 text-[#111]/55";
    default:
      return "bg-[#111]/05 text-[#111]/65";
  }
}
