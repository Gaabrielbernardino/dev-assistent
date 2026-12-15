export type MethodologyAsk =
  | { kind: 'import_skill'; source: 'local' | 'github'; ref: string }
  | { kind: 'create_custom'; label: string }
  | { kind: 'use_auto' }
  /** Usuário quer metodologia, mas ainda não disse skill/custom/auto. */
  | { kind: 'prompt_choice' };

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function looksGithub(ref: string): boolean {
  return /^https?:\/\/github\.com\//i.test(ref.trim());
}

/**
 * “usa a skill builder-brief”
 * “importa a skill https://github.com/org/repo”
 * “cria minhas próprias etapas”
 * “metodologia custom Meu método”
 * “volta pro auto”
 * “quero usar uma skill” / “definir metodologia”
 */
export function parseMethodologyUtterance(utterance: string): MethodologyAsk | null {
  const text = normalize(utterance);
  if (!text) return null;

  if (
    /\b(volta|voltar|usa|usar|segue|seguir|continua|continuar|fica|ficar)\b.*\b(metodologia\s+|modo\s+)?auto\b/.test(
      text,
    ) ||
    /\bmetodologia\s+auto\b/.test(text) ||
    /\bmodo\s+auto\b/.test(text) ||
    /\bcontinuar\s+com\s+(o\s+)?auto\b/.test(text)
  ) {
    return { kind: 'use_auto' };
  }

  if (
    /minhas?\s+proprias?\s+etapas|etapas\s+proprias|construir\s+(?:as\s+)?(?:minhas?\s+)?etapas|metodologia\s+custom|cria(?:r)?\s+(?:uma\s+)?metodologia\s+custom|cria(?:r)?\s+custom|criar\s+minhas?\s+proprias?\s+etapas/.test(
      text,
    )
  ) {
    const named =
      /(?:chamad[ao]|nome|com\s+nome)\s+(.+)$/.exec(text)?.[1]?.trim() ||
      /metodologia\s+custom(?:izada)?\s+(.+)$/.exec(text)?.[1]?.trim();
    return {
      kind: 'create_custom',
      label: named && named.length > 1 ? named.replace(/[.,;!?]+$/, '') : 'Meu método',
    };
  }

  const skillBare =
    /^(?:usa|usar|segue|seguir|importa|importar|aplica|aplicar|carrega|carregar)\s+(?:a\s+)?skill$/.test(
      text,
    ) ||
    /^(?:quero\s+)?(?:usar|seguir|importar)\s+(?:uma\s+)?skill$/.test(text);
  if (skillBare) {
    return { kind: 'prompt_choice' };
  }

  const skill =
    /(?:usa|usar|segue|seguir|importa|importar|aplica|aplicar|carrega|carregar)\s+(?:a\s+)?skill\s+(.+)$/.exec(
      text,
    ) ||
    /(?:skill)\s+(https?:\/\/\S+|[a-z0-9][\w./-]{1,80})$/.exec(text);
  if (skill) {
    const captured = skill[1].trim().replace(/[.,;!?]+$/, '');
    if (!captured || /^(local|instalada|do github|nome|link|url)$/.test(captured)) {
      return { kind: 'prompt_choice' };
    }
    const githubInUtterance = utterance.match(/https?:\/\/github\.com\/\S+/i);
    if (githubInUtterance || looksGithub(captured)) {
      const ref = (githubInUtterance?.[0] ?? captured).replace(/[.,;!?]+$/, '');
      return { kind: 'import_skill', source: 'github', ref };
    }
    // Nome local = primeiro token (ignora “neste projeto”, etc.).
    const ref = captured.split(/\s+/)[0]!.replace(/[.,;!?]+$/, '');
    if (!ref) return { kind: 'prompt_choice' };
    return { kind: 'import_skill', source: 'local', ref };
  }

  // Resposta curta: só URL do GitHub (nome local vem com “usar a skill …” ou via UI).
  if (/^https?:\/\/github\.com\/\S+$/i.test(text)) {
    const ref = utterance.trim().replace(/[.,;!?]+$/, '');
    return { kind: 'import_skill', source: 'github', ref };
  }

  if (
    /(?:quero\s+usar\s+(?:uma\s+)?skill|importar\s+(?:uma\s+)?skill|seguir\s+(?:uma\s+)?skill)/.test(
      text,
    ) ||
    /(?:definir|escolher|trocar)\s+(?:a\s+)?metodologia/.test(text) ||
    /(?:qual|que)\s+metodologia/.test(text) ||
    /como\s+(?:quer|quero)\s+organizar\s+as\s+etapas/.test(text)
  ) {
    return { kind: 'prompt_choice' };
  }

  return null;
}
