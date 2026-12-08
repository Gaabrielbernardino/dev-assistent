/**
 * Directory picker seam for the Ask project chip.
 *
 * Web: no reliable OS path — returns null / canPickDirectory=false.
 * Electron (preload deskAssistant): same API, bridge fills a real localPath.
 */

export type PickedDirectory = {
  path: string;
  name: string;
};

export function canPickDirectory(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (
    window as Window & {
      deskAssistant?: { pickDirectory?: () => Promise<PickedDirectory | null> };
    }
  ).deskAssistant;
  return typeof bridge?.pickDirectory === "function";
}

export async function pickDirectory(): Promise<PickedDirectory | null> {
  if (typeof window === "undefined") return null;
  const bridge = (
    window as Window & {
      deskAssistant?: { pickDirectory?: () => Promise<PickedDirectory | null> };
    }
  ).deskAssistant;
  if (typeof bridge?.pickDirectory === "function") {
    return bridge.pickDirectory();
  }
  return null;
}
