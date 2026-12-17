import type { OrderSubAgentRun } from "@/lib/api";

const STATUS_LABEL: Record<OrderSubAgentRun["status"], string> = {
  running: "Em execução",
  done: "Concluído",
  failed: "Falhou",
  cancelled: "Cancelado",
  rejected: "Recusado",
};

const CAPABILITY_LABEL: Record<string, string> = {
  research: "Pesquisa",
  review: "Revisão",
};

/** Sub-agents read-only que o agente acionou (nunca editam arquivos). */
export function SubAgentsPanel({ runs }: { runs: OrderSubAgentRun[] }) {
  if (runs.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="ui-eyebrow">Sub-agents (somente leitura)</h3>
      <ul className="space-y-2">
        {runs.map((run) => (
          <li key={run.subOrderId} className="ui-card p-3 text-xs">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg-muted">
              <strong className="font-medium text-fg">
                {CAPABILITY_LABEL[run.capability] ?? run.capability}
              </strong>
              <span>{STATUS_LABEL[run.status]}</span>
              {run.provider ? <span>· {run.provider}</span> : null}
            </p>
            {run.task ? (
              <p className="mt-1 leading-relaxed text-fg">{run.task}</p>
            ) : null}
            {run.summary ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-fg-muted">
                  Ver resultado
                </summary>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-fg-muted">
                  {run.summary}
                </p>
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
