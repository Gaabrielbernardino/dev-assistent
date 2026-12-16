/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type DeskDecisionPayload = {
  title: string;
  body: string;
  risk?: "low" | "medium" | "high" | null;
  interpretedAction?: string | null;
  projectSlug: string | null;
  projectName: string | null;
  requireCommitMessage?: boolean;
  commitMessage?: string | null;
};

type DeskDecisionResult = {
  action: "confirm" | "reject";
  projectSlug: string | null;
  commitMessage?: string | null;
} | null;

interface DeskAssistantBridge {
  isNative?: boolean;
  pickDirectory?: () => Promise<{ path: string; name: string } | null>;
  getVersion?: () => Promise<string>;
  isPackaged?: () => Promise<boolean>;
  getPlatform?: () => Promise<{ platform: string; arch: string }>;
  checkForUpdates?: () => Promise<{
    updateAvailable: boolean;
    currentVersion: string;
    latestVersion: string;
    offer: {
      currentVersion: string;
      latestVersion: string;
      releaseName: string;
      releaseUrl: string;
      downloadUrl: string;
      prerelease: boolean;
      notes: string | null;
    } | null;
  }>;
  openExternal?: (url: string) => Promise<boolean>;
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
