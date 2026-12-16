/** Preferência de superfície Ask | Chat (default Ask). */
export type DeskSurface = "ask" | "chat";

const STORAGE_KEY = "desk.surface";

export function readDeskSurface(): DeskSurface {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)?.trim();
    if (raw === "chat") return "chat";
  } catch {
    // ignore
  }
  return "ask";
}

export function writeDeskSurface(surface: DeskSurface): void {
  try {
    localStorage.setItem(STORAGE_KEY, surface);
  } catch {
    // ignore
  }
}
