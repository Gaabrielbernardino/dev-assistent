import { useCallback, useEffect, useRef, useState } from "react";
import { getOrderChanges, type Order } from "@/lib/api";

/** "Desfazer" só aparece na última solicitação concluída que realmente mudou arquivos. */
export function useCanUndo(
  order: Order | null,
  latestDoneOrderId: string | null,
): boolean {
  const undoCandidateId =
    order?.undoBaseline &&
    order.status === "done" &&
    order.id === latestDoneOrderId
      ? order.id
      : null;
  const [undoHasChanges, setUndoHasChanges] = useState<{
    id: string;
    has: boolean;
  } | null>(null);
  useEffect(() => {
    if (!undoCandidateId) return;
    let cancelled = false;
    getOrderChanges(undoCandidateId)
      .then((c) => {
        if (!cancelled)
          setUndoHasChanges({
            id: undoCandidateId,
            has: c.available && c.total > 0,
          });
      })
      .catch(() => {
        if (!cancelled) setUndoHasChanges({ id: undoCandidateId, has: false });
      });
    return () => {
      cancelled = true;
    };
  }, [undoCandidateId]);

  return (
    Boolean(undoCandidateId) &&
    undoHasChanges?.id === undoCandidateId &&
    undoHasChanges.has
  );
}

/** Copiar o resumo do agente com feedback "Copiado" por ~1,8s. */
export function useCopyAgentSummary(
  order: Order | null,
  onError: (message: string) => void,
) {
  const [summaryCopied, setSummaryCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSummaryCopied(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [order?.id, order?.agentSummary]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const summary = order?.agentSummary;
  const copyAgentSummary = useCallback(async () => {
    const text = summary?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setSummaryCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setSummaryCopied(false);
        timerRef.current = null;
      }, 1800);
    } catch {
      onError("Não foi possível copiar a resposta");
    }
  }, [summary, onError]);

  return { summaryCopied, copyAgentSummary };
}
