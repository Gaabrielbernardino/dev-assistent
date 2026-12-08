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
}

interface Window {
  deskAssistant?: DeskAssistantBridge;
}
