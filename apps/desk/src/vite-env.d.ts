/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type DeskDecisionProject = {
  slug: string;
  name: string;
};

type DeskDecisionPayload = {
  title: string;
  body: string;
  risk?: "low" | "medium" | "high" | null;
  interpretedAction?: string | null;
  projects: DeskDecisionProject[];
  selectedSlug?: string | null;
};

type DeskDecisionResult = {
  action: "confirm" | "reject";
  projectSlug: string | null;
} | null;

interface DeskAssistantBridge {
  isNative?: boolean;
  pickDirectory?: () => Promise<{ path: string; name: string } | null>;
  windowMinimize?: () => Promise<void>;
  windowMaximizeToggle?: () => Promise<boolean>;
  windowClose?: () => Promise<void>;
  windowIsMaximized?: () => Promise<boolean>;
  onWindowState?: (
    callback: (state: { maximized: boolean }) => void,
  ) => () => void;
  showDecisionPrompt?: (
    payload: DeskDecisionPayload,
  ) => Promise<DeskDecisionResult>;
  closeDecisionPrompt?: () => Promise<void>;
  notifyAttention?: (payload: {
    title: string;
    body: string;
  }) => Promise<void>;
}

interface Window {
  deskAssistant?: DeskAssistantBridge;
}
