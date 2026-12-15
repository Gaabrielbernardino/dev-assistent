export type NativeDecisionPayload = {
  title: string;
  body: string;
  risk?: "low" | "medium" | "high" | null;
  reason?: string | null;
  interpretedAction?: string | null;
  effectSummary?: string | null;
  limitsSummary?: string | null;
  /** Mensagem embutida em `effectSummary`, para trocá-la se o usuário editar. */
  originalCommitMessage?: string | null;
  alternatives?: string[];
  gitBranch?: string | null;
  projectSlug: string | null;
  projectName: string | null;
  requireCommitMessage?: boolean;
  commitMessage?: string | null;
};

export type NativeDecisionResult = {
  action: "confirm" | "reject";
  projectSlug: string | null;
  commitMessage?: string | null;
  selectedAlternative?: string | null;
} | null;

type DeskAssistantDecisionBridge = {
  isNative?: boolean;
  showDecisionPrompt?: (
    payload: NativeDecisionPayload,
  ) => Promise<NativeDecisionResult>;
  closeDecisionPrompt?: () => Promise<void>;
  notifyAttention?: (payload: {
    title: string;
    body: string;
  }) => Promise<void>;
};

function bridge(): DeskAssistantDecisionBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window as Window & { deskAssistant?: DeskAssistantDecisionBridge }
  ).deskAssistant;
}

export function isNativeDesk(): boolean {
  return Boolean(bridge()?.isNative);
}

/** Só true se o preload Electron expõe o popup de decisão. */
export function canShowNativeDecisionPrompt(): boolean {
  return typeof bridge()?.showDecisionPrompt === "function";
}

export async function showNativeDecisionPrompt(
  payload: NativeDecisionPayload,
): Promise<NativeDecisionResult | undefined> {
  const api = bridge()?.showDecisionPrompt;
  if (!api) return undefined;
  try {
    return await api(payload);
  } catch (error) {
    console.error("[desk] showDecisionPrompt failed", error);
    return undefined;
  }
}

export async function closeNativeDecisionPrompt(): Promise<void> {
  try {
    await bridge()?.closeDecisionPrompt?.();
  } catch (error) {
    console.error("[desk] closeDecisionPrompt failed", error);
  }
}

export async function notifyNativeAttention(payload: {
  title: string;
  body: string;
}): Promise<void> {
  try {
    await bridge()?.notifyAttention?.(payload);
  } catch (error) {
    console.error("[desk] notifyAttention failed", error);
  }
}
