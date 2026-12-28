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
  ollama: publicAsset("agent-icons/ollama.svg"),
};

const MONOCHROME_ICON_SUFFIX = /(^|\/)(cursor|openai|grok|ollama)\.svg$/i;

/** Ícone do executor (lista e chip). */
export function providerIconSrc(id: AgentBackendId | null | undefined): string {
  if (!id) return PROVIDER_ICON.cursor;
  return PROVIDER_ICON[id] ?? PROVIDER_ICON.cursor;
}

/**
 * SVGs monocromáticos usam `currentColor`, mas entram via `<img>` —
 * no tema escuro precisam de invert para contrastar com o chip glass.
 */
export function brandIconClassName(src: string | null | undefined): string {
  if (!src || !MONOCHROME_ICON_SUFFIX.test(src)) {
    return "object-contain";
  }
  return "object-contain opacity-90 dark:invert dark:opacity-95";
}

function defaultModelIconForProvider(
  provider: AgentBackendId | null | undefined,
): string | null {
  switch (provider) {
    case "codex":
      return publicAsset("agent-icons/openai.svg");
    case "claude-code":
      return publicAsset("agent-icons/claudecode-color.svg");
    case "antigravity":
      return publicAsset("agent-icons/gemini-color.svg");
    case "cursor":
      return publicAsset("agent-icons/cursor.svg");
    case "ollama":
      return publicAsset("agent-icons/ollama.svg");
    default:
      return null;
  }
}

/** Ícone da marca do modelo LLM (Gemini, Claude, OpenAI, …). */
export function modelBrandIconSrc(
  modelId: string | null | undefined,
  provider?: AgentBackendId | null,
): string | null {
  const id = (modelId || "").toLowerCase().trim();
  if (!id) return defaultModelIconForProvider(provider);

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
    return publicAsset("agent-icons/claudecode-color.svg");
  }
  if (
    id.includes("gpt") ||
    id.includes("o3") ||
    id.includes("o1") ||
    id.includes("o4") ||
    id.includes("codex") ||
    id.includes("openai")
  ) {
    return publicAsset("agent-icons/openai.svg");
  }
  if (id.includes("grok")) return publicAsset("agent-icons/grok.svg");
  if (id.includes("deepseek")) {
    return publicAsset("agent-icons/deepseek-color.svg");
  }
  if (id.includes("mistral")) {
    return publicAsset("agent-icons/mistral-color.svg");
  }
  if (id.includes("qwen")) return publicAsset("agent-icons/qwen-color.svg");
  if (id.includes("kimi")) return publicAsset("agent-icons/kimi-color.svg");
  if (id.includes("llama") || id.includes("meta")) {
    return publicAsset("agent-icons/meta-color.svg");
  }

  // Cursor: Auto / Composer — NÃO casar o `auto` genérico do Codex.
  if (id === "auto-smart" || id.includes("composer")) {
    return publicAsset("agent-icons/cursor.svg");
  }
  if (id === "auto") {
    return (
      defaultModelIconForProvider(provider) ??
      publicAsset("agent-icons/cursor.svg")
    );
  }

  return defaultModelIconForProvider(provider);
}
