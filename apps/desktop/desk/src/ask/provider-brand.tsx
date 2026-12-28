import type { AgentBackendId } from "@/lib/api";
import { brandIconClassName, providerIconSrc } from "./agent-icons";

const LABEL: Record<AgentBackendId, string> = {
  cursor: "Cursor",
  antigravity: "Antigravity",
  "claude-code": "Claude Code",
  codex: "Codex",
  ollama: "Ollama",
};

/** Ícone + nome em texto (mesmo padrão para todos). */
export function ProviderBrandMark({
  id,
  className = "",
}: {
  id: AgentBackendId;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-2 text-fg ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={providerIconSrc(id)}
        alt=""
        width={18}
        height={18}
        className={`h-[18px] w-[18px] shrink-0 ${brandIconClassName(providerIconSrc(id))}`}
      />
      <span className="truncate text-sm font-medium">{LABEL[id] ?? id}</span>
    </span>
  );
}
