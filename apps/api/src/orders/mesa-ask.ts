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

const BLOCK_RE_SOURCE = /:::mesa-ask\s*([\s\S]*?):::/i.source;

type RawBlock = { start: number; end: number; body: string };

/**
 * Troca o conteúdo de cercas ``` por espaços (mesmo tamanho, índices
 * preservados). Blocos `:::mesa-ask` citados dentro de código — ex.: o
 * agente explicando o formato — não são perguntas reais.
 */
function maskCodeFences(text: string): string {
  const lines = text.split('\n');
  let inFence = false;
  return lines
    .map((line) => {
      const isFence = /^\s*(```|~~~)/.test(line);
      if (isFence) {
        inFence = !inFence;
        return ' '.repeat(line.length);
      }
      return inFence ? ' '.repeat(line.length) : line;
    })
    .join('\n');
}

function findBlocks(text: string): RawBlock[] {
  const masked = maskCodeFences(text);
  const re = new RegExp(BLOCK_RE_SOURCE, 'gi');
  const blocks: RawBlock[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    blocks.push({
      start: m.index,
      end: m.index + m[0].length,
      body: text.slice(m.index, m.index + m[0].length),
    });
  }
  return blocks.map((b) => ({
    ...b,
    body: b.body
      .replace(/^:::mesa-ask\s*/i, '')
      .replace(/:::$/, '')
      .trim(),
  }));
}

/** O agente às vezes embrulha o JSON em ```json dentro do bloco. */
function unwrapJsonFence(body: string): string {
  return body
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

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
    let id = asString(row.id) || `opt-${i + 1}`;
    if (options.some((o) => o.id === id)) id = `opt-${i + 1}`;
    if (options.some((o) => o.id === id || o.label === label)) return;
    options.push({
      id,
      label,
      recommended: Boolean(row.recommended ?? row.default),
    });
  });
  // Uma única opção "recomendada" — mais de uma é ambíguo na UI.
  let seenRecommended = false;
  for (const option of options) {
    if (option.recommended && seenRecommended) option.recommended = false;
    if (option.recommended) seenRecommended = true;
  }
  return options.length > 0 ? options.slice(0, 8) : undefined;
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
    // Id duplicado faria duas perguntas compartilharem a mesma resposta.
    let id = asString(row.id) || `q-${i + 1}`;
    if (items.some((it) => it.id === id)) id = `q-${i + 1}`;
    if (items.some((it) => it.id === id)) id = `q-${i + 1}-${items.length}`;
    items.push({
      id,
      prompt: prompt.slice(0, 500),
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
  const blocks = findBlocks(text);
  if (blocks.length === 0) {
    // Heurística conservadora: só pergunta no fim do texto (ver inferLooseAsk).
    return inferLooseAsk(text);
  }
  try {
    // Vale o último bloco: é o que o agente deixou como estado final.
    const parsed = JSON.parse(
      unwrapJsonFence(blocks[blocks.length - 1].body),
    ) as Record<string, unknown>;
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

const LIST_PREFIX_RE = /^(?:[-*•]\s+|\d+[\).]\s+)/;
const CLOSING_LINE_RE =
  /^(aguardo|fico\s+no\s+aguardo|fico\s+aguardando|obrigad|valeu|responda|me\s+diga|assim\s+que)/i;

type LooseLine = { text: string; isList: boolean; isQuestion: boolean };

function toLooseLine(raw: string): LooseLine {
  const isList = LIST_PREFIX_RE.test(raw);
  const text = raw
    .replace(LIST_PREFIX_RE, '')
    .replace(/[*_`]+/g, '')
    .trim();
  const isHeading = /^#{1,6}\s/.test(raw);
  return {
    text,
    isList,
    isQuestion: !isHeading && text.endsWith('?'),
  };
}

function looksLikeRealQuestion(text: string): boolean {
  if (text.length > 300) return false;
  // "Ok?", "Certo?" — sem conteúdo para responder.
  if (text.split(/\s+/).length < 3) return false;
  return isMeaningfulPrompt(text);
}

/**
 * Fallback quando o agente pergunta em prosa sem o bloco :::mesa-ask.
 *
 * Deliberadamente conservador — falso positivo trava a etapa pedindo resposta
 * a algo que não é pergunta. Só vale pergunta que está NO FIM do texto (o que
 * o agente deixou pendente), opcionalmente seguida de uma lista curta de
 * opções. Perguntas no meio do relatório (retóricas, já respondidas),
 * em código, citações ou títulos são ignoradas.
 */
function inferLooseAsk(text: string): MesaAsk | null {
  if (text.length > 4000) return null;
  const lines = maskCodeFences(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('>'))
    .map(toLooseLine)
    .filter((line) => line.text);
  if (lines.length === 0) return null;

  let lastQ = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].isQuestion) {
      lastQ = i;
      break;
    }
  }
  if (lastQ < 0) return null;

  // Depois da última pergunta só cabem opções (itens de lista curtos) e,
  // no máximo, uma frase de encerramento. Prosa depois = já foi tratada.
  const trailing = lines.slice(lastQ + 1);
  const optionLines: LooseLine[] = [];
  let closing = 0;
  for (const line of trailing) {
    if (line.isList && !line.isQuestion && line.text.length <= 120) {
      optionLines.push(line);
    } else if (CLOSING_LINE_RE.test(line.text) && closing === 0) {
      closing += 1;
    } else {
      return null;
    }
  }
  if (optionLines.length > 8) return null;

  // Perguntas contíguas que terminam em lastQ.
  let start = lastQ;
  while (start - 1 >= 0 && lines[start - 1].isQuestion && lastQ - start < 3) {
    start -= 1;
  }
  const group = lines.slice(start, lastQ + 1);
  // Item de lista com "?" no meio de uma lista de relatório
  // ("1. Testes. 2. Token?") não é pergunta ao usuário.
  const before = lines[start - 1];
  if (group.every((l) => l.isList) && before?.isList && !before.isQuestion) {
    return null;
  }
  const questionTexts = group
    .map((l) => l.text)
    .filter((t) => looksLikeRealQuestion(t));
  if (questionTexts.length === 0 || questionTexts.length !== group.length) {
    return null;
  }

  const joined = questionTexts.join(' ');
  const kind: MesaAsk['kind'] = /\bdefini[cç][aã]o|definir\b/i.test(joined)
    ? 'definitions'
    : /\baprov|port[aã]o|\b(posso|podemos|quer\s+que\s+eu|devo)\b[^?]*\b(avan[cç]|segu|continu)/i.test(
          joined,
        )
      ? 'gate'
      : 'questions';

  const explicitOptions =
    questionTexts.length === 1 && optionLines.length >= 2 && optionLines.length <= 6
      ? optionLines.map((l, i) => ({ id: `opt-${i + 1}`, label: l.text }))
      : undefined;
  const items: MesaAskItem[] = questionTexts.map((prompt, i) => ({
    id: `q-${i + 1}`,
    prompt,
    options:
      explicitOptions ??
      (kind === 'gate' && questionTexts.length === 1
        ? [
            { id: 'yes', label: 'Aprovar e avançar', recommended: true },
            { id: 'revise', label: 'Pedir revisão antes' },
            { id: 'no', label: 'Não avançar ainda' },
          ]
        : undefined),
    allowCustom: true,
  }));

  const preamble = lines
    .slice(0, start)
    .map((l) => l.text)
    .join('\n')
    .slice(-600)
    .trim();
  return {
    kind,
    title:
      kind === 'gate'
        ? 'Aprovar saída da etapa'
        : kind === 'definitions'
          ? 'Definições necessárias'
          : 'Perguntas para você',
    summary: preamble || undefined,
    items,
  };
}

/** Remove todos os blocos reais (fora de código) do texto exibido. */
export function stripMesaAskBlock(summary: string): string {
  let out = summary;
  for (const block of findBlocks(summary).reverse()) {
    out = out.slice(0, block.start) + out.slice(block.end);
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function hasMesaAskBlock(summary: string | null | undefined): boolean {
  return Boolean(summary) && findBlocks(summary as string).length > 0;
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
