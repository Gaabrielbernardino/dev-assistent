export const ASK_QUERY_PROJECT = "projeto";
export const ASK_QUERY_SESSION = "sessao";

export type AskContextQuery = {
  projeto: string | null;
  sessao: string | null;
};

export function readAskContextQuery(
  searchParams: URLSearchParams,
): AskContextQuery {
  const projeto = searchParams.get(ASK_QUERY_PROJECT)?.trim() || null;
  const sessao = searchParams.get(ASK_QUERY_SESSION)?.trim() || null;
  return { projeto, sessao };
}

export function buildAskContextQuery(input: {
  projeto: string;
  sessao: string;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set(ASK_QUERY_PROJECT, input.projeto);
  params.set(ASK_QUERY_SESSION, input.sessao);
  return params;
}

export function askContextQueryMatches(
  searchParams: URLSearchParams,
  projeto: string,
  sessao: string,
): boolean {
  return (
    searchParams.get(ASK_QUERY_PROJECT) === projeto &&
    searchParams.get(ASK_QUERY_SESSION) === sessao
  );
}

export function askContextHref(
  pathname: string,
  projeto: string,
  sessao: string,
) {
  const q = buildAskContextQuery({ projeto, sessao }).toString();
  return `${pathname}?${q}`;
}

/** Par projeto/sessão para APIs de solicitação — URL da aba tem prioridade sobre a sessão global. */
export function orderContextFromAsk(
  searchParams: URLSearchParams,
  session?: {
    activeProjectSlug: string | null;
    activeWorkSessionId: string | null;
  } | null,
): { projectSlug?: string; workSessionId?: string } {
  const { projeto, sessao } = readAskContextQuery(searchParams);
  const projectSlug =
    projeto ?? session?.activeProjectSlug ?? undefined;
  const workSessionId =
    sessao ?? session?.activeWorkSessionId ?? undefined;
  if (!projectSlug && !workSessionId) return {};
  return {
    ...(projectSlug ? { projectSlug } : {}),
    ...(workSessionId ? { workSessionId } : {}),
  };
}
