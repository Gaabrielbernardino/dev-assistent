/**
 * Perfil do harness da mesa: enxuga append/System sem perder regras
 * onde headless e follow-ups importam.
 */

/** Follow-ups na UI só fazem sentido após implementação (próximo passo). */
export function shouldIncludeFollowUpsHint(
  intent: string | null | undefined,
): boolean {
  return intent === 'implement';
}

export type CliHarnessProfile = 'light' | 'full';

/**
 * `question` / `review` → harness mínimo (menos cache write).
 * Demais (implement, git, login, unknown) → completo.
 */
export function resolveCliHarnessProfile(
  intent: string | null | undefined,
  utterance = '',
): CliHarnessProfile {
  if (intent === 'question' || intent === 'review') return 'light';
  if (/\b(login|oauth|autenticar?|codex login|claude auth)\b/i.test(utterance)) {
    return 'full';
  }
  return 'full';
}

export function buildCliSystemExtras(input: {
  intent: string | null;
  utterance: string;
}): string[] {
  const profile = resolveCliHarnessProfile(input.intent, input.utterance);
  const shared = [
    'Nunca apague, limpe nem altere a pasta apps/data/ (projetos, sessão, solicitações).',
    'Regras/skills/MCP do projeto: use a descoberta nativa do CLI (AGENTS.md, CLAUDE.md, configs locais). Não peça que a mesa reinsira o catálogo.',
  ];

  if (profile === 'light') {
    return [
      'Ambiente headless: responda direto; não explore o repo além do necessário para a solicitação.',
      'Não rode test suite nem lint/build a menos que o usuário peça.',
      ...shared,
    ];
  }

  const gitFast =
    input.intent === 'commit' ||
    input.intent === 'push' ||
    /\b(commit|commitar|commita|push|sobe|subir)\b/i.test(input.utterance);

  return [
    'Ambiente headless: não abra editor interativo; em git commit use sempre -m "mensagem".',
    'Seja direto: não explore o repo inteiro, não rode test suite (vitest/npm test/pytest) nem lint/build a menos que o usuário peça explicitamente.',
    'Não faça loops longos de espera (sleep/curl em loop até localhost subir). Cheque no máximo 2–3 vezes com timeout curto (≤5s cada); se não responder, reporte o erro e siga — não trave a mesa.',
    gitFast
      ? 'Solicitação de commit/push: faça só git status → git add -A → git commit -m "…" → git push (se solicitado). Não rode testes nem leia dezenas de arquivos antes.'
      : 'Prefira a menor sequência de ferramentas que cumpra a solicitação.',
    'Se a solicitação for login/OAuth (codex login, claude auth, etc.): execute o comando, imprima a URL de autorização assim que existir (texto puro, sem esperar o usuário terminar), e deixe o processo em background até o login concluir. A mesa abre o navegador automaticamente.',
    ...shared,
  ];
}
