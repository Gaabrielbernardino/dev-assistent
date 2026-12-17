import { useEffect, useState } from "react";
import { getSessionConflicts, type ConflictStatus } from "@/lib/api";

const POLL_MS = 8_000;

/** Conflitos de git da sessão ativa (poll) + estado da view de resolução. */
export function useConflictStatus(activeProjectSlug: string | null) {
  const [conflictView, setConflictView] = useState<{
    open: boolean;
    path: string | null;
  }>({ open: false, path: null });
  const [conflictStatus, setConflictStatus] = useState<ConflictStatus | null>(
    null,
  );

  useEffect(() => {
    if (!activeProjectSlug) {
      setConflictStatus(null);
      setConflictView({ open: false, path: null });
      return;
    }
    let cancelled = false;
    async function pollConflicts() {
      try {
        const next = await getSessionConflicts();
        if (cancelled) return;
        setConflictStatus(next);
      } catch {
        if (!cancelled) setConflictStatus(null);
      }
    }
    void pollConflicts();
    const timer = window.setInterval(() => void pollConflicts(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeProjectSlug]);

  return { conflictView, setConflictView, conflictStatus, setConflictStatus };
}
