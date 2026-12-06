import type { Order } from "@/lib/api";
import { statusLabel, statusTone } from "./ask-labels";

function DoneIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
    </svg>
  );
}

function RejectedIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <path d="M3.5 3.5 8.5 8.5M8.5 3.5 3.5 8.5" />
    </svg>
  );
}

export function StatusPill({
  status,
  size = "sm",
}: {
  status: Order["status"];
  size?: "sm" | "md";
}) {
  const icon =
    status === "done" ? (
      <DoneIcon className="h-2.5 w-2.5 shrink-0 opacity-90" />
    ) : status === "rejected" ? (
      <RejectedIcon className="h-2.5 w-2.5 shrink-0 opacity-85" />
    ) : null;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium ${statusTone(status)} ${
        size === "md" ? "px-2.5 py-0.5 text-xs" : "px-2 py-0.5 text-[10px]"
      }`}
    >
      {icon}
      {statusLabel(status)}
    </span>
  );
}

export function OrderOutcomeHint({ order }: { order: Order }) {
  if (order.status === "done") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-[#0d7a5f]/16 bg-[#0d7a5f]/05 px-3.5 py-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0d7a5f]/14 text-[#0a5c47]"
        >
          <DoneIcon className="h-3 w-3" />
        </span>
        <p className="text-sm leading-relaxed text-[#0a5c47]/88">
          <span className="font-medium text-[#0a5c47]">Concluído</span>
          {order.agentSummary
            ? " — o resumo do agente está abaixo."
            : " — pedido finalizado nesta sessão."}
        </p>
      </div>
    );
  }

  if (order.status === "rejected") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-[#8a1c14]/12 bg-[#8a1c14]/04 px-3.5 py-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#8a1c14]/10 text-[#8a1c14]"
        >
          <RejectedIcon className="h-3 w-3" />
        </span>
        <p className="text-sm leading-relaxed text-[#111]/68">
          <span className="font-medium text-[#111]/82">Recusado</span>
          {" — "}
          {order.message?.trim() ||
            "nenhuma execução foi iniciada neste pedido."}
        </p>
      </div>
    );
  }

  return null;
}