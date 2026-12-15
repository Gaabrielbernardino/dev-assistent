import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "desk.historyWidthPx";
export const HISTORY_WIDTH_MIN = 240;
export const HISTORY_WIDTH_MAX = 560;
export const HISTORY_WIDTH_DEFAULT = 320;

function clampWidth(px: number): number {
  return Math.min(HISTORY_WIDTH_MAX, Math.max(HISTORY_WIDTH_MIN, Math.round(px)));
}

function readStoredWidth(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n)) return clampWidth(n);
  } catch {
    // ignore
  }
  return HISTORY_WIDTH_DEFAULT;
}

export function useHistoryWidth() {
  const [widthPx, setWidthPx] = useState(HISTORY_WIDTH_DEFAULT);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setWidthPx(readStoredWidth());
    setReady(true);
  }, []);

  const setWidth = useCallback((next: number) => {
    const clamped = clampWidth(next);
    setWidthPx(clamped);
    try {
      localStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  return { widthPx, setWidth, ready };
}
