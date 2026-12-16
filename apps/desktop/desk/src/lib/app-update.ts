const RELEASES_API =
  "https://api.github.com/repos/Gaabrielbernardino/dev-assistent/releases?per_page=10";

const DISMISSED_VERSION_KEY = "desk.update.dismissedVersion";

export type AppUpdateOffer = {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseUrl: string;
  downloadUrl: string;
  prerelease: boolean;
  notes: string | null;
};

type GithubReleaseAsset = {
  name: string;
  browser_download_url: string;
};

type GithubRelease = {
  tag_name: string;
  name: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
  assets: GithubReleaseAsset[];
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

function pickDownloadUrl(
  release: GithubRelease,
  platform: string,
  arch: string,
): string {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const byName = (predicate: (name: string) => boolean) =>
    assets.find((asset) => predicate(asset.name))?.browser_download_url;

  if (platform === "win32") {
    return (
      byName(
        (name) =>
          /Setup/i.test(name) && name.toLowerCase().endsWith(".exe"),
      ) ?? release.html_url
    );
  }

  if (platform === "darwin") {
    const archToken = arch === "arm64" ? "mac-arm64" : "mac-x64";
    return (
      byName(
        (name) =>
          name.toLowerCase().includes(archToken) &&
          name.toLowerCase().endsWith(".dmg"),
      ) ??
      byName((name) => name.toLowerCase().endsWith(".dmg")) ??
      release.html_url
    );
  }

  return release.html_url;
}

function shortenNotes(body: string | null): string | null {
  if (!body?.trim()) return null;
  const cleaned = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^#{1,6}\s/.test(line))
    .slice(0, 4)
    .join(" ");
  if (!cleaned) return null;
  return cleaned.length > 220 ? `${cleaned.slice(0, 217)}…` : cleaned;
}

async function resolveCurrentVersion(): Promise<string | null> {
  try {
    const fromBridge = await window.deskAssistant?.getVersion?.();
    if (fromBridge?.trim()) return normalizeVersion(fromBridge);
  } catch {
    /* fall through */
  }
  return null;
}

async function resolvePlatform(): Promise<{ platform: string; arch: string }> {
  try {
    const fromBridge = await window.deskAssistant?.getPlatform?.();
    if (fromBridge?.platform) return fromBridge;
  } catch {
    /* fall through */
  }
  const platform =
    navigator.userAgent.includes("Mac")
      ? "darwin"
      : navigator.userAgent.includes("Win")
        ? "win32"
        : "unknown";
  const arch = navigator.userAgent.includes("ARM") ? "arm64" : "x64";
  return { platform, arch };
}

export async function fetchLatestAppUpdate(options?: {
  respectDismissed?: boolean;
}): Promise<AppUpdateOffer | null> {
  const currentVersion = await resolveCurrentVersion();
  if (!currentVersion) return null;

  const response = await fetch(RELEASES_API, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!response.ok) {
    throw new Error(`Falha ao consultar releases (${response.status})`);
  }

  const releases = (await response.json()) as GithubRelease[];
  if (!Array.isArray(releases)) return null;

  const latest = releases.find(
    (release) => !release.draft && Boolean(release.tag_name),
  );
  if (!latest) return null;

  const latestVersion = normalizeVersion(latest.tag_name);
  if (!isVersionNewer(latestVersion, currentVersion)) return null;

  if (options?.respectDismissed) {
    const dismissed = readDismissedUpdateVersion();
    if (dismissed && normalizeVersion(dismissed) === latestVersion) {
      return null;
    }
  }

  const { platform, arch } = await resolvePlatform();
  return {
    currentVersion,
    latestVersion,
    releaseName: latest.name?.trim() || `v${latestVersion}`,
    releaseUrl: latest.html_url,
    downloadUrl: pickDownloadUrl(latest, platform, arch),
    prerelease: Boolean(latest.prerelease),
    notes: shortenNotes(latest.body),
  };
}

export async function openUpdateDownload(url: string): Promise<void> {
  const bridge = window.deskAssistant?.openExternal;
  if (bridge) {
    await bridge(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
