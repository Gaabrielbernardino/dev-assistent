import type { OrderInbox, OrderInboxItem, Project } from "@/lib/api";
import { StatusPill } from "./order-status-ui";
import { shortTime } from "./ask-labels";

function riskChip(risk: OrderInboxItem["risk"]) {
  if (risk === "high") {
    return "border-danger/40 bg-danger/10 text-danger";
  }
  if (risk === "medium") {
    return "border-warning/40 bg-warning/10 text-warning";
  }
  return "border-line bg-subtle text-fg-muted";
}

export function PendingInbox({
  inbox,
  projects,
  selectedId,
  busy,
  onSelect,
  onConfirm,
  onReject,
  onDefer,
  onRetry,
}: {
  inbox: OrderInbox | null;
  projects: Project[];
  selectedId?: string | null;
  busy?: boolean;
  onSelect: (item: OrderInboxItem) => void;
  onConfirm: (item: OrderInboxItem) => void;
  onReject: (item: OrderInboxItem) => void;
  onDefer: (item: OrderInboxItem) => void;
  onRetry: (item: OrderInboxItem) => void;
}) {
  if (!inbox) {
    return (
      <p className="px-3 py-4 text-xs text-fg-muted">Carregando inbox…</p>
    );
  }

  if (inbox.total === 0) {
    return (
      <div className="mx-1 flex min-h-[7rem] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong px-4 py-6 text-center">
        <p className="text-sm font-medium text-fg">Nada pendente</p>
        <p className="text-xs text-fg-muted">
          Confirmações e falhas de todos os projetos aparecem aqui.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 px-1 pb-2">
      {inbox.groups.map((group) => {
        const projectName =
          projects.find((p) => p.slug === group.projectSlug)?.name ||
          group.projectSlug ||
          "Sem projeto";
        return (
          <section key={group.projectSlug ?? "none"}>
            <div className="sticky top-0 z-[1] bg-sidebar/80 px-2 py-1.5 backdrop-blur-xl">
              <h2 className="ui-eyebrow flex items-center justify-between gap-2">
                <span className="truncate">{projectName}</span>
                <span className="tabular-nums text-fg-muted">
                  {group.items.length}
                </span>
              </h2>
            </div>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const selected = selectedId === item.id;
                const action =
                  item.interpretedAction || item.intent || "solicitação";
                return (
                  <li
                    key={item.id}
                    className={`rounded-lg border px-2.5 py-2 transition ${
                      selected
                        ? "border-fg/25 bg-fg/5"
                        : "border-transparent hover:border-line hover:bg-[var(--glass-hover)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(item)}
                      className="w-full text-left"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill status={item.status} />
                        {item.isDeferred ? (
                          <span className="rounded-full border border-line bg-subtle px-1.5 py-0.5 text-[10px] text-fg-muted">
                            Adiado
                          </span>
                        ) : null}
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${riskChip(item.risk)}`}
                        >
                          {item.risk === "high"
                            ? "Alto"
                            : item.risk === "medium"
                              ? "Médio"
                              : "Baixo"}
                        </span>
                        <span className="ml-auto text-[10px] tabular-nums text-fg-muted">
                          {shortTime(item.updatedAt)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-snug text-fg">
                        {item.confirmationPrompt ||
                          item.message ||
                          item.utterance}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-fg-muted">
                        <span>Alvo: {action}</span>
                        {item.gitBranch ? (
                          <span className="font-mono">{item.gitBranch}</span>
                        ) : null}
                      </p>
                    </button>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.status === "needs_confirmation" &&
                      !item.isDeferred ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onConfirm(item)}
                            className="ui-btn ui-btn-primary ui-btn-sm"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onReject(item)}
                            className="ui-btn ui-btn-secondary ui-btn-sm"
                          >
                            Negar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDefer(item)}
                            className="ui-btn ui-btn-ghost ui-btn-sm"
                            title="Adia por 1 hora"
                          >
                            Adiar
                          </button>
                        </>
                      ) : null}
                      {item.status === "needs_confirmation" &&
                      item.isDeferred ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onConfirm(item)}
                          className="ui-btn ui-btn-secondary ui-btn-sm"
                        >
                          Abrir agora
                        </button>
                      ) : null}
                      {(item.status === "failed" ||
                        item.status === "error") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRetry(item)}
                          className="ui-btn ui-btn-secondary ui-btn-sm"
                        >
                          Tentar de novo
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
