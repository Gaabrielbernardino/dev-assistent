"use client";

import type { OrderAgentUsage } from "@/lib/api";

export function formatAgentCost(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value > 0 && value < 0.01) {
    return "< $0.01";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export function formatAgentTokens(
  usage: OrderAgentUsage["usage"] | null | undefined,
): string {
  if (usage?.totalTokens == null) return "—";
  return `${usage.totalTokens.toLocaleString("pt-BR")} tokens`;
}

type TaskRow = NonNullable<OrderAgentUsage["tasks"]>[number];

function taskRows(usage: OrderAgentUsage): TaskRow[] {
  const tasks = usage.tasks ?? [];
  if (tasks.length > 0) return tasks;
  if (!usage.usage && !usage.modelId && usage.costUsd == null) return [];
  return [
    {
      label: "Execução principal",
      status: usage.usage ? "finished" : "running",
      modelId: usage.modelId,
      usage: usage.usage,
      costUsd: usage.costUsd,
    },
  ];
}

export function AgentUsagePanel({
  usage,
  compact,
}: {
  usage: OrderAgentUsage;
  compact?: boolean;
}) {
  const rows = taskRows(usage);
  const showTable = rows.length > 0;

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <p className="text-xs leading-relaxed text-[var(--muted)]">
        Total — modelo{" "}
        <strong className="font-medium text-[var(--ink)]">
          {usage.modelId ?? "—"}
        </strong>
        {" · "}
        {formatAgentTokens(usage.usage)}
        {" · "}
        {formatAgentCost(usage.costUsd)}
      </p>
      {showTable ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-white/60">
          <table className="w-full min-w-[320px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
                <th className="px-3 py-2 font-semibold">Task</th>
                <th className="px-3 py-2 font-semibold">Modelo</th>
                <th className="px-3 py-2 font-semibold">Tokens</th>
                <th className="px-3 py-2 font-semibold">Custo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.map((task, index) => (
                <tr key={`${task.label}:${index}`}>
                  <td className="max-w-[12rem] px-3 py-2 font-medium text-[var(--ink)]">
                    <span className="line-clamp-2">{task.label}</span>
                    {task.status ? (
                      <span className="mt-0.5 block font-[family-name:var(--font-mono)] text-[10px] font-normal text-[#111]/40">
                        {task.status}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-[family-name:var(--font-mono)] text-[11px] text-[#111]/70">
                    {task.modelId ?? usage.modelId ?? "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-[#111]/75">
                    {formatAgentTokens(task.usage)}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-[#111]/75">
                    {formatAgentCost(task.costUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}