const DISMISSED_VERSION_KEY = "desk.update.dismissedVersion";

export type AppUpdateOffer = {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseUrl: string;
  downloadUrl: string;
  assetName?: string | null;
  prerelease: boolean;
  notes: string | null;
};

export type AppUpdateCheckResult = {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  offer: AppUpdateOffer | null;
};

export type AppUpdateProgress = {
  phase: "downloading" | "installing" | "error" | string;
  percent: number | null;
  transferred: number;
  total: number;
  message?: string;
};

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

/** Compara SemVer MAJOR.MINOR.PATCH (ignora sufixo pré-release). */
export function isVersionNewer(remote: string, local: string): boolean {
  const a = normalizeVersion(remote)
    .split("-")[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
  const b = normalizeVersion(local)
    .split("-")[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left > right) return true;
    if (left < right) return false;
  }
  return false;
}

export function readDismissedUpdateVersion(): string | null {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY);
  } catch {
    return null;
  }
}

export function dismissUpdateVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_VERSION_KEY, normalizeVersion(version));
  } catch {
    /* ignore quota / private mode */
  }
}

export function clearDismissedUpdateVersion(): void {
  try {
    localStorage.removeItem(DISMISSED_VERSION_KEY);
  } catch {
    /* ignore */
  }
}

export async function checkAppUpdate(): Promise<AppUpdateCheckResult> {
  const bridge = window.deskAssistant?.checkForUpdates;
  if (bridge) {
    return bridge();
  }

  throw new Error(
    "Verificação de atualização disponível apenas no app desktop.",
  );
}

export async function fetchLatestAppUpdate(options?: {
  respectDismissed?: boolean;
}): Promise<AppUpdateOffer | null> {
  const result = await checkAppUpdate();
  if (!result.updateAvailable || !result.offer) return null;

  if (options?.respectDismissed) {
    const dismissed = readDismissedUpdateVersion();
    if (
      dismissed &&
      normalizeVersion(dismissed) ===
        normalizeVersion(result.offer.latestVersion)
    ) {
      return null;
    }
  }

  return result.offer;
}

/** Download + instalação in-app (Windows NSIS / Mac substitui o .app). */
export async function installAppUpdate(offer: AppUpdateOffer): Promise<void> {
  const bridge = window.deskAssistant?.installUpdate;
  if (!bridge) {
    throw new Error("Instalação in-app disponível apenas no app desktop.");
  }
  const url = offer.downloadUrl.toLowerCase();
  if (url.includes("github.com/") && url.includes("/releases/tag/")) {
    throw new Error(
      "Instalador não encontrado nesta release. Abra a página de releases.",
    );
  }
  await bridge(offer);
}

export async function openUpdateDownload(url: string): Promise<void> {
  const bridge = window.deskAssistant?.openExternal;
  if (bridge) {
    await bridge(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function subscribeUpdateProgress(
  callback: (progress: AppUpdateProgress) => void,
): () => void {
  const bridge = window.deskAssistant?.onUpdateProgress;
  if (!bridge) return () => undefined;
  return bridge(callback);
}
