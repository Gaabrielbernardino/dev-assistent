import type { QueueInfo } from "./project-activity";

type QueuedOrderCardProps = {
  /** null enquanto a posição ainda não chegou da API. */
  info: QueueInfo | null;
  busy: boolean;
  onOpenBlocker: () => void;
  onLeaveQueue: () => void;
};

/** Solicitação esperando a vez: por que espera, quando começa e como agir. */
export function QueuedOrderCard({
  info,
  busy,
  onOpenBlocker,
  onLeaveQueue,
}: QueuedOrderCardProps) {
  const blocker = info?.blocker ?? null;
  const needsDecision = blocker?.kind === "decision";
  const title = !info
    ? "Na fila"
    : info.position === 1
      ? "Na fila: é a próxima"
      : `Na fila: ${info.position}ª posição`;

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
        needsDecision
          ? "border-warning/40 bg-warning/8"
          : "border-line bg-surface"
      }`}
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold text-fg">{title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">
          {blocker ? (
            <>
              {needsDecision
                ? "Começa assim que você decidir se mantém as alterações de "
                : "Começa sozinha quando terminar "}
              <span className="font-medium text-fg">“{blocker.title}”</span>
              {blocker.place ? ` (${blocker.place})` : ""}.
            </>
          ) : (
            "Começa sozinha assim que o projeto ficar livre."
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={onLeaveQueue}
          title="Cancela esta solicitação antes de começar; nada é alterado"
          className="ui-btn ui-btn-ghost ui-btn-sm"
        >
          Tirar da fila
        </button>
        {blocker ? (
          <button
            type="button"
            disabled={busy}
            onClick={onOpenBlocker}
            className={`ui-btn ui-btn-sm ${
              needsDecision ? "ui-btn-primary" : "ui-btn-secondary"
            }`}
          >
            {needsDecision ? "Decidir agora" : "Ver execução"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
