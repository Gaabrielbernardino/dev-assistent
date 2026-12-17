import {
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { getOrder, type DeskSession, type Order } from "@/lib/api";
import { readAskContextQuery } from "./ask-context-url";
import { orderSnapshotChanged } from "./desk-helpers";
import type { DeskSurface } from "./desk-surface";

type Deps = {
  order: Order | null;
  history: Order[];
  session: DeskSession | null;
  searchParams: URLSearchParams;
  deskSurface: DeskSurface;
  setOrder: Dispatch<SetStateAction<Order | null>>;
  setHistory: Dispatch<SetStateAction<Order[]>>;
  refreshHistory: () => unknown;
  refreshSession: () => unknown;
  focusOrder: (item: Order) => void;
};

/**
 * Poll da solicitação em voo (inclusive accepted_stub/processing, senão a UI
 * fica em “Sem execução” até um reload). No Chat, prioriza a Order `running`
 * da sessão (stream na bolha). Também foca o filho de failover uma vez.
 */
export function useOrderPolling({
  order,
  history,
  session,
  searchParams,
  deskSurface,
  setOrder,
  setHistory,
  refreshHistory,
  refreshSession,
  focusOrder,
}: Deps) {
  /** Só auto-foca o filho uma vez, após ver a falha no poll — não trava clique na solicitação/sessão falhos. */
  const pendingFailoverFocusRef = useRef<string | null>(null);

  const latest = useRef({ refreshHistory, refreshSession, focusOrder });
  latest.current = { refreshHistory, refreshSession, focusOrder };

  const chatRunningId =
    deskSurface === "chat"
      ? (history.find((item) => {
          const fromUrl = readAskContextQuery(searchParams);
          const workSessionId = session?.active
            ? (session.activeWorkSessionId ?? undefined)
            : (fromUrl.sessao ?? session?.activeWorkSessionId ?? undefined);
          if (
            workSessionId &&
            item.workSessionId &&
            item.workSessionId !== workSessionId
          ) {
            return false;
          }
          return item.status === "running";
        })?.id ?? null)
      : null;

  const inFlightExecution =
    order?.executionState === "processing" ||
    order?.executionState === "retrying";

  useEffect(() => {
    const pollTarget =
      (chatRunningId
        ? history.find((item) => item.id === chatRunningId)
        : null) ?? order;
    if (!pollTarget) return;
    const orderId = pollTarget.id;
    const inFlight =
      pollTarget.status === "running" ||
      pollTarget.status === "accepted_stub" ||
      pollTarget.executionState === "processing" ||
      pollTarget.executionState === "retrying";
    if (!inFlight) return;

    let cancelled = false;
    const applyNext = (next: Order) => {
      if (cancelled) return;
      // Poll sem mudança não pode re-renderizar a página inteira.
      setOrder((prev) =>
        prev?.id === orderId
          ? orderSnapshotChanged(prev, next)
            ? next
            : prev
          : prev,
      );
      setHistory((prev) => {
        const index = prev.findIndex((item) => item.id === orderId);
        if (index < 0) return [next, ...prev].slice(0, 80);
        if (!orderSnapshotChanged(prev[index]!, next)) return prev;
        const copy = [...prev];
        copy[index] = next;
        return copy;
      });
      if (
        next.status === "done" ||
        next.status === "failed" ||
        next.status === "cancelled"
      ) {
        void latest.current.refreshHistory();
        if (next.status === "failed") {
          pendingFailoverFocusRef.current = next.id;
          void latest.current.refreshSession();
        }
      }
    };

    const tick = () => {
      void getOrder(orderId)
        .then(applyNext)
        .catch(() => undefined);
    };
    tick();
    // Chat + running: poll mais rápido para o stream de assistantText.
    const intervalMs =
      deskSurface === "chat" && pollTarget.status === "running" ? 400 : 1500;
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // Só reinicia o poll ao mudar de solicitação / fase em voo — não a cada progress tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    order?.id,
    order?.status,
    chatRunningId,
    deskSurface,
    inFlightExecution,
  ]);

  // Filho de failover: foca uma vez quando aparecer no histórico.
  useEffect(() => {
    const parentId = pendingFailoverFocusRef.current;
    if (!parentId) return;
    const child = history.find(
      (item) =>
        item.retriedFromOrderId === parentId &&
        (item.quotaFailover ||
          item.status === "running" ||
          item.status === "accepted_stub"),
    );
    if (!child) return;
    pendingFailoverFocusRef.current = null;
    latest.current.focusOrder(child);
    void latest.current.refreshSession();
  }, [history]);
}
