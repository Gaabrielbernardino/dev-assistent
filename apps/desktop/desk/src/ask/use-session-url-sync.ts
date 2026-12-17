import { useEffect, useRef, type MutableRefObject } from "react";
import {
  activateWorkSession,
  ensureWorkSession,
  getSession,
  listWorkSessions,
  type DeskSession,
} from "@/lib/api";
import {
  askContextHref,
  askContextQueryMatches,
  readAskContextQuery,
} from "./ask-context-url";

type Deps = {
  session: DeskSession | null;
  searchParams: URLSearchParams;
  contextQueryKey: string;
  pathname: string;
  router: {
    replace: (href: string, opts?: { scroll?: boolean }) => void;
  };
  /** true enquanto um handler troca projeto/sessão e a URL ainda está desatualizada. */
  skipUrlSyncRef: MutableRefObject<boolean>;
  setSession: (session: DeskSession) => void;
  setError: (message: string | null) => void;
  refreshWorkSessions: (projectSlug: string | null | undefined) => unknown;
};

/** Sincroniza `?projeto=&sessao=` ↔ sessão ativa da mesa (nos dois sentidos). */
export function useSessionUrlSync({
  session,
  searchParams,
  contextQueryKey,
  pathname,
  router,
  skipUrlSyncRef,
  setSession,
  setError,
  refreshWorkSessions,
}: Deps) {
  const refreshWorkSessionsRef = useRef(refreshWorkSessions);
  refreshWorkSessionsRef.current = refreshWorkSessions;

  // URL → sessão: ativa o contexto pedido pela query.
  useEffect(() => {
    const { projeto, sessao } = readAskContextQuery(searchParams);
    if (!projeto && !sessao) return;

    let cancelled = false;
    (async () => {
      skipUrlSyncRef.current = true;
      try {
        const desk = await getSession();
        if (sessao) {
          if (
            desk.activeWorkSessionId === sessao &&
            desk.active &&
            (!projeto || desk.activeProjectSlug === projeto)
          ) {
            if (!cancelled) setSession(desk);
            return;
          }
          const ws = await activateWorkSession(sessao);
          if (projeto && ws.projectSlug !== projeto && !cancelled) {
            setError("A sessão da URL não pertence a esse projeto.");
          }
        } else if (projeto) {
          if (
            desk.active &&
            desk.activeProjectSlug === projeto &&
            desk.activeWorkSessionId
          ) {
            if (!cancelled) setSession(desk);
            return;
          }
          const list = await listWorkSessions(projeto);
          if (list.length > 0) {
            await activateWorkSession(list[list.length - 1]!.id);
          } else {
            // ensure no servidor evita corrida (Strict Mode / hydrate duplo)
            await ensureWorkSession(projeto);
          }
        }
        if (!cancelled) {
          const next = await getSession();
          setSession(next);
          void refreshWorkSessionsRef.current(next.activeProjectSlug ?? projeto);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Contexto da URL inválido",
          );
        }
      } finally {
        skipUrlSyncRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextQueryKey, searchParams]);

  // Sessão → URL.
  useEffect(() => {
    if (skipUrlSyncRef.current) return;

    const { projeto: qProjeto, sessao: qSessao } =
      readAskContextQuery(searchParams);
    const hasQuery = Boolean(qProjeto || qSessao);

    if (
      !session?.active ||
      !session.activeProjectSlug ||
      !session.activeWorkSessionId
    ) {
      if (hasQuery) {
        router.replace(pathname, { scroll: false });
      }
      return;
    }

    if (
      askContextQueryMatches(
        searchParams,
        session.activeProjectSlug,
        session.activeWorkSessionId,
      )
    ) {
      return;
    }

    router.replace(
      askContextHref(
        pathname,
        session.activeProjectSlug,
        session.activeWorkSessionId,
      ),
      { scroll: false },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    session?.active,
    session?.activeProjectSlug,
    session?.activeWorkSessionId,
    pathname,
    router,
    searchParams,
    contextQueryKey,
  ]);
}
