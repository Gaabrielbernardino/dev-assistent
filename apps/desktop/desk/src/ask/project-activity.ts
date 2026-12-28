import { useEffect, useRef, useState } from "react";
import {
  getProjectActivity,
  type ProjectActivity,
  type WorkSession,
} from "@/lib/api";

const POLL_MS = 2500;

/**
 * Quem usa a pasta da sessão aberta (projeto ou cópia isolada), quem espera a vez
 * e o que roda em paralelo nas outras pastas do projeto.
 * `signal` força uma leitura imediata (ex.: a solicitação em foco mudou de status);
 * `onChange` avisa quando a fila andou, para o histórico acompanhar.
 */
export function useProjectActivity(
  projectSlug: string | null,
  workSessionId: string | null,
  signal: string,
  onChange: () => void,
): ProjectActivity | null {
  const [state, setState] = useState<{
    key: string;
    activity: ProjectActivity;
  } | null>(null);
  const signatureRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const key = `${projectSlug ?? ""}:${workSessionId ?? ""}`;

  useEffect(() => {
    signatureRef.current = null;
  }, [key]);

  useEffect(() => {
    if (!projectSlug) return;
    let cancelled = false;
    const tick = () => {
      if (document.hidden) return;
      void getProjectActivity(projectSlug, workSessionId)
        .then((activity) => {
          if (cancelled) return;
          const signature = JSON.stringify(activity);
          const previous = signatureRef.current;
          if (previous === signature) return;
          signatureRef.current = signature;
          setState({ key, activity });
          if (previous !== null) onChangeRef.current();
        })
        .catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [projectSlug, workSessionId, key, signal]);

  return state && state.key === key ? state.activity : null;
}

export type QueueInfo = {
  /** 1 = próxima a rodar. */
  position: number;
  blocker: {
    kind: "running" | "decision";
    title: string;
    /** Onde está, quando não é na sessão aberta (ex.: “Sessão 2”). */
    place: string | null;
  } | null;
};

export function queueInfoByOrder(
  activity: ProjectActivity | null,
  workSessions: WorkSession[],
  activeWorkSessionId: string | null,
): Map<string, QueueInfo> {
  const map = new Map<string, QueueInfo>();
  if (!activity) return map;
  const current = activity.current;
  const place =
    current && current.workSessionId !== activeWorkSessionId
      ? (workSessions.find((ws) => ws.id === current.workSessionId)?.title ??
        current.projectSlug)
      : null;
  const blocker = current
    ? { kind: current.kind, title: current.title, place }
    : null;
  activity.queue.forEach((item, index) => {
    map.set(item.orderId, { position: index + 1, blocker });
  });
  return map;
}

export type SessionActivity = "running" | "decision" | "queued";

/** Estado de cada sessão do projeto, para sinalizar nas abas. */
export function activityBySession(
  activity: ProjectActivity | null,
): Record<string, SessionActivity> {
  const map: Record<string, SessionActivity> = {};
  // Fila primeiro: rodando ou esperando decisão prevalece na mesma sessão.
  for (const item of activity?.parallel ?? []) {
    if (!item.workSessionId) continue;
    if (item.kind !== "queued" || !map[item.workSessionId]) {
      map[item.workSessionId] = item.kind;
    }
  }
  for (const item of activity?.queue ?? []) {
    if (item.workSessionId) map[item.workSessionId] = "queued";
  }
  const current = activity?.current;
  if (current?.workSessionId) map[current.workSessionId] = current.kind;
  return map;
}

/** Aviso no composer: o que acontece com o que for enviado agora. */
export function composerQueueHint(
  activity: ProjectActivity | null,
  isolated: boolean,
): string | null {
  if (!activity) return null;
  const waiting = activity.queue.length;
  const suffix = waiting > 0 ? ` (${waiting} na espera)` : "";
  if (activity.current?.kind === "running") {
    return isolated
      ? `Agente trabalhando nesta cópia isolada. O que você enviar entra na fila${suffix}.`
      : `Agente trabalhando neste projeto. O que você enviar entra na fila${suffix}. Para rodar ao mesmo tempo, crie uma sessão com cópia isolada.`;
  }
  if (activity.current?.kind === "decision") {
    return `Há alterações esperando sua decisão. O que você enviar fica na fila até lá${suffix}.`;
  }
  return null;
}
