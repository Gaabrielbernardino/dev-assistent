/**
 * Bloco estruturado que o agente encerra quando precisa do usuário
 * (perguntas, definições ou portão de etapa) — skills tipo builder-brief.
 *
 * Formato no final do agentSummary:
 * :::mesa-ask
 * { "kind": "questions"|"definitions"|"gate", ... }
 * :::
 */

export type MesaAskOption = {
  id: string;
  label: string;
  recommended?: boolean;
};

export type MesaAskItem = {
  id: string;
  prompt: string;
  options?: MesaAskOption[];
  allowCustom?: boolean;
};

export type MesaAsk = {
  kind: 'questions' | 'definitions' | 'gate';
  title: string;
  summary?: string;
  checklist?: string[];
  items: MesaAskItem[];
};

const BLOCK_RE = /:::mesa-ask\s*([\s\S]*?):::/i;

/** Prompt inventado pelo fallback antigo — não deve abrir Ask. */
const GENERIC_ASK_PROMPT_RE =
  /^o agente pediu sua resposta para continuar esta etapa/i;

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

/** Pergunta utilizável: texto real, não vazio/só pontuação/placeholder. */
function isMeaningfulPrompt(prompt: string): boolean {
  const text = prompt.trim();
  if (!text) return false;
  if (GENERIC_ASK_PROMPT_RE.test(text)) return false;
  // Exige letras/números de verdade (rejeita "?", "...", "—").
  const substance = text.replace(/[^\p{L}\p{N}]+/gu, '');
  return substance.length >= 3;
}

function parseOptions(raw: unknown): MesaAskOption[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const options: MesaAskOption[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const row = item as Record<string, unknown>;
    const label = asString(row.label ?? row.text ?? row.title);
    if (!label) return;
    options.push({
      id: asString(row.id) || `opt-${i + 1}`,
      label,
      recommended: Boolean(row.recommended ?? row.default),
    });
  });
  return options.length > 0 ? options : undefined;
}

function parseItems(raw: unknown): MesaAskItem[] {
  if (!Array.isArray(raw)) return [];
  const items: MesaAskItem[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const row = item as Record<string, unknown>;
    const prompt = asString(
      row.prompt ?? row.question ?? row.label ?? row.title,
    );
    if (!isMeaningfulPrompt(prompt)) return;
    items.push({
      id: asString(row.id) || `q-${i + 1}`,
      prompt,
      options: parseOptions(row.options ?? row.choices),
      allowCustom:
        row.allowCustom === undefined ? true : Boolean(row.allowCustom),
    });
  });
  return items;
}

export function parseMesaAsk(summary: string | null | undefined): MesaAsk | null {
  const text = summary?.trim() ?? '';
  if (!text) return null;
  const match = BLOCK_RE.exec(text);
  if (!match) {
    // Heurística: agente perguntou sem bloco (ex.: "Responda:" / "?")
    // — só se parecer entrevista curta, não relatório longo.
    return inferLooseAsk(text);
  }
  try {
    const parsed = JSON.parse(match[1].trim()) as Record<string, unknown>;
    const kindRaw = asString(parsed.kind).toLowerCase();
    const kind: MesaAsk['kind'] =
      kindRaw === 'definitions' || kindRaw === 'definition'
        ? 'definitions'
        : kindRaw === 'gate' || kindRaw === 'approval'
          ? 'gate'
          : 'questions';
    const title =
      asString(parsed.title) ||
      (kind === 'gate'
        ? 'Aprovar saída da etapa'
        : kind === 'definitions'
          ? 'Definições necessárias'
          : 'Perguntas para você');
    let items = parseItems(parsed.items ?? parsed.questions);
    if (kind === 'gate' && items.length === 0) {
      const gatePrompt = asString(parsed.summary);
      items = [
        {
          id: 'approve',
          prompt: isMeaningfulPrompt(gatePrompt)
            ? gatePrompt
            : 'Posso avançar para a próxima etapa?',
          options: [
            { id: 'yes', label: 'Aprovar e avançar', recommended: true },
            { id: 'revise', label: 'Pedir revisão antes' },
            { id: 'no', label: 'Não avançar ainda' },
          ],
          allowCustom: true,
        },
      ];
    }
    if (items.length === 0) return null;
    const checklist = Array.isArray(parsed.checklist)
      ? parsed.checklist
          .map((line) => asString(line))
          .filter(Boolean)
      : undefined;
    return {
      kind,
      title,
      summary: asString(parsed.summary) || undefined,
      checklist: checklist && checklist.length > 0 ? checklist : undefined,
      items: items.slice(0, 8),
    };
  } catch {
    return null;
  }
}

/** Fallback quando o agente pergunta em prosa sem o bloco :::mesa-ask. */
function inferLooseAsk(text: string): MesaAsk | null {
  const lower = text.toLowerCase();
  const asks =
    /\?\s*$/m.test(text) ||
    /\b(responda|me diga|escolha|qual\s+destas|preciso\s+(que\s+)?(voc[eê]|vc)\s+(defina|escolha|confirme))\b/i.test(
      text,
    );
  if (!asks) return null;
  // Relatórios longos com uma interrogação no meio não contam.
  if (text.length > 2800) return null;
  const questionLines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith('?') || /^\d+[\).]/.test(line))
    .slice(0, 6);
  // Sem linha de pergunta concreta → não inventar Ask genérico
  // (isso abria a mesa pedindo resposta a "nada").
  if (questionLines.length === 0) return null;
  const items: MesaAskItem[] = questionLines
    .map((prompt, i) => ({
      id: `q-${i + 1}`,
      prompt: prompt.replace(/^\d+[\).]\s*/, ''),
      allowCustom: true,
    }))
    .filter((item) => isMeaningfulPrompt(item.prompt));
  if (items.length === 0) return null;
  const kind: MesaAsk['kind'] = /\bdefini[cç][aã]o|definir\b/i.test(lower)
    ? 'definitions'
    : /\baprov|port[aã]o|avan[cç]ar\b/i.test(lower)
      ? 'gate'
      : 'questions';
  return {
    kind,
    title:
      kind === 'gate'
        ? 'Aprovar saída da etapa'
        : kind === 'definitions'
          ? 'Definições necessárias'
          : 'Perguntas para você',
    summary: text.slice(0, 600),
    items,
  };
}

export function stripMesaAskBlock(summary: string): string {
  return summary.replace(BLOCK_RE, '').trim();
}

export function formatAskAnswers(input: {
  ask: MesaAsk;
  answers: Array<{ itemId: string; value: string }>;
}): string {
  const lines = [
    `Respostas do usuário para “${input.ask.title}” (${input.ask.kind}):`,
  ];
  const summary = input.ask.summary?.trim();
  if (summary) {
    lines.push('', 'Contexto da pergunta original:', summary);
  }
  lines.push('', 'Respostas:');
  for (const item of input.ask.items) {
    const answer = input.answers.find((a) => a.itemId === item.id);
    const value = answer?.value?.trim();
    if (!value) continue;
    lines.push(`- ${item.prompt} → ${value}`);
  }
  lines.push(
    '',
    'Continue a etapa com essas respostas. Se ainda precisar de algo, use de novo o bloco :::mesa-ask. Se a etapa estiver pronta para o portão, peça aprovação com kind=gate.',
  );
  return lines.join('\n');
}
