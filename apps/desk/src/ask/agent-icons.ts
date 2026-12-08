import type { AgentBackendId } from "@/lib/api";

/** Respeita `base` do Vite (`./` no Electron/file://). */
function publicAsset(path: string): string {
  const relative = path.replace(/^\//, "");
  const base = import.meta.env.BASE_URL || "/";
  return `${base}${relative}`;
}

const PROVIDER_ICON: Record<AgentBackendId, string> = {
  cursor: publicAsset("agent-icons/cursor.svg"),
  antigravity: publicAsset("agent-icons/antigravity-color.svg"),
  "claude-code": publicAsset("agent-icons/claude-color.svg"),
  codex: publicAsset("agent-icons/codex-color.svg"),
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
    return publicAsset("agent-icons/gemini-color.svg");
  }
  if (
    id.includes("claude") ||
    id.includes("opus") ||
    id.includes("sonnet") ||
    id.includes("haiku")
  ) {
    return publicAsset("agent-icons/claude-color.svg");
  }
  if (
    id.includes("gpt") ||
    id.includes("o3") ||
    id.includes("o1") ||
    id.includes("codex")
  ) {
    return publicAsset("agent-icons/openai.svg");
  }
  if (id.includes("grok")) return publicAsset("agent-icons/grok.svg");
  if (id.includes("deepseek")) return publicAsset("agent-icons/deepseek-color.svg");
  if (id.includes("mistral")) return publicAsset("agent-icons/mistral-color.svg");
  if (id.includes("qwen")) return publicAsset("agent-icons/qwen-color.svg");
  if (id.includes("kimi")) return publicAsset("agent-icons/kimi-color.svg");
  if (id.includes("llama") || id.includes("meta")) {
    return publicAsset("agent-icons/meta-color.svg");
  }
  if (id.includes("composer") || id.includes("auto")) {
    return publicAsset("agent-icons/cursor.svg");
  }
  return null;
}
