export type AgentFollowUp = {
  label: string;
  utterance: string;
  recommended?: boolean;
};

const FOLLOWUPS_FENCE =
  /```(?:followups|follow-ups|proximos-passos)\s*\n([\s\S]*?)```/i;

const FOLLOWUPS_MARKER =
  /(?:^|\n)---\s*followups?\s*---\s*\n([\s\S]*?)(?:\n---\s*end\s*---\s*$|$)/i;

function sanitizeFollowUp(raw: unknown): AgentFollowUp | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as {
    label?: unknown;
    utterance?: unknown;
    recommended?: unknown;
  };
  const label =
    typeof item.label === 'string' ? item.label.trim().slice(0, 80) : '';
  const utterance =
    typeof item.utterance === 'string'
      ? item.utterance.trim().slice(0, 500)
      : '';
  if (!label || !utterance) return null;
  const followUp: AgentFollowUp = { label, utterance };
  if (item.recommended === true) {
    followUp.recommended = true;
  }
  return followUp;
}

function parseJsonArray(text: string): AgentFollowUp[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items = parsed
      .map(sanitizeFollowUp)
      .filter((item): item is AgentFollowUp => item !== null)
      .slice(0, 3);
    // No máximo uma opção marcada como recomendada (a primeira).
    let sawRecommended = false;
    return items.map((item) => {
      if (!item.recommended) return item;
      if (sawRecommended) {
        const { recommended: _drop, ...rest } = item;
        return rest;
      }
      sawRecommended = true;
      return item;
    });
  } catch {
    return [];
  }
}

/**
 * Extrai opções de próximo passo do texto final do agente e remove o bloco
 * estruturado do resumo exibido ao usuário.
 */
export function extractFollowUps(raw: string): {
  summary: string;
  followUps: AgentFollowUp[];
} {
  const text = raw?.trim() ?? '';
  if (!text) {
    return { summary: '', followUps: [] };
  }

  const fence = text.match(FOLLOWUPS_FENCE);
  if (fence) {
    const followUps = parseJsonArray(fence[1] ?? '');
    const summary = text.replace(fence[0], '').trim();
    return { summary, followUps };
  }

  const marker = text.match(FOLLOWUPS_MARKER);
  if (marker) {
    const followUps = parseJsonArray(marker[1] ?? '');
    const summary = text.replace(marker[0], '').trim();
    return { summary, followUps };
  }

  return { summary: text, followUps: [] };
}

export const FOLLOWUPS_PROMPT_HINT = [
  'Se houver um próximo passo útil e opcional (implementar, documentar, outro caminho),',
  'termine a resposta com um bloco exatamente neste formato (máximo 3 opções):',
  '```followups',
  '[{"label":"texto curto do botão","utterance":"solicitação completo se o usuário escolher","recommended":true}]',
  '```',
  'Marque exatamente uma opção com "recommended":true (a mais natural a seguir). Omita o bloco se não houver bifurcação real.',
  'Não peça confirmação de alto impacto — o controlador faz isso.',
].join('\n');
