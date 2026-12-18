/// <reference types="vite/client" />

interface MonacoEnvironmentConfig {
  getWorker(workerId: string, label: string): Worker;
}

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
      assetName?: string | null;
      prerelease: boolean;
      notes: string | null;
    } | null;
  }>;
  installUpdate?: (offer: {
    currentVersion: string;
    latestVersion: string;
    releaseName: string;
    releaseUrl: string;
    downloadUrl: string;
    assetName?: string | null;
    prerelease: boolean;
    notes: string | null;
  }) => Promise<{ ok: boolean; mode: string; path: string }>;
  openExternal?: (url: string) => Promise<boolean>;
  onUpdateProgress?: (
    callback: (progress: {
      phase: string;
      percent: number | null;
      transferred: number;
      total: number;
      message?: string;
    }) => void,
  ) => () => void;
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
  termStart?: (
    cwd?: string | null,
  ) => Promise<{ id: string; cwd: string; shell: string }>;
  termExec?: (
    id: string,
    command: string,
  ) => Promise<{ ok: boolean; cwd: string; code: number | null; busy?: boolean }>;
  termWrite?: (id: string, data: string) => Promise<void>;
  termInterrupt?: (id: string) => Promise<void>;
  termDispose?: (id: string) => Promise<void>;
  termPorts?: () => Promise<
    { port: number; address: string; pid: number | null }[]
  >;
  onTermData?: (callback: (id: string, data: string) => void) => () => void;
  notifyAttention?: (payload: {
    title: string;
    body: string;
  }) => Promise<void>;
}

interface Window {
  deskAssistant?: DeskAssistantBridge;
  MonacoEnvironment?: MonacoEnvironmentConfig;
}

declare var MonacoEnvironment: MonacoEnvironmentConfig | undefined;
