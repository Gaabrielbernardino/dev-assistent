import type { AgentBackendId } from "@/lib/api";

const PROVIDER_ICON: Record<AgentBackendId, string> = {
  cursor: "/agent-icons/cursor.svg",
  stub: "/agent-icons/cursor.svg",
  antigravity: "/agent-icons/antigravity-color.svg",
  "claude-code": "/agent-icons/claude-color.svg",
  codex: "/agent-icons/codex-color.svg",
};

/** Ícone do executor (lista e chip). */
export function providerIconSrc(id: AgentBackendId | null | undefined): string {
  if (!id) return PROVIDER_ICON.cursor;
  return PROVIDER_ICON[id] ?? PROVIDER_ICON.cursor;
}

/** Ícone da marca do modelo LLM (Gemini, Claude, OpenAI, …). */
export function modelBrandIconSrc(
  modelId: string | null | undefined,
): string | null {
  const id = (modelId || "").toLowerCase();
  if (!id) return null;
  if (
    id.includes("gemini") ||
    id.includes("neon") ||
    id.includes("carbon") ||
    id.includes("hydrogen") ||
    id.includes("orchestrator")
  ) {
    return "/agent-icons/gemini-color.svg";
  }
  if (
    id.includes("claude") ||
    id.includes("opus") ||
    id.includes("sonnet") ||
    id.includes("haiku")
  ) {
    return "/agent-icons/claude-color.svg";
  }
  if (
    id.includes("gpt") ||
    id.includes("o3") ||
    id.includes("o1") ||
    id.includes("codex")
  ) {
    return "/agent-icons/openai.svg";
  }
  if (id.includes("grok")) return "/agent-icons/grok.svg";
  if (id.includes("deepseek")) return "/agent-icons/deepseek-color.svg";
  if (id.includes("mistral")) return "/agent-icons/mistral-color.svg";
  if (id.includes("qwen")) return "/agent-icons/qwen-color.svg";
  if (id.includes("kimi")) return "/agent-icons/kimi-color.svg";
  if (id.includes("llama") || id.includes("meta")) {
    return "/agent-icons/meta-color.svg";
  }
  if (id.includes("composer") || id.includes("auto")) {
    return "/agent-icons/cursor.svg";
  }
  return null;
}
