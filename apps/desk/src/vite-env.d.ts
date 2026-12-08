/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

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
}

interface Window {
  deskAssistant?: DeskAssistantBridge;
}
