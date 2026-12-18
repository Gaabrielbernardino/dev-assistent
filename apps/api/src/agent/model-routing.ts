import type { AgentBackendId } from './backend.js';

/**
 * Roteamento de modelo "Inteligente": escolhe modelo + esforço a partir do
 * texto da solicitação. Heurística determinística (sem ML, sem chamada extra):
 * mesma entrada ⇒ mesma saída. Quem usa o modo Manual nunca passa por aqui.
 */

/** Versão da heurística: muda se pesos/limiares mudarem. */
export const MODEL_ROUTING_POLICY_VERSION = 1;

export type RoutingMode = 'manual' | 'smart';
export type RoutingPreference = 'economy' | 'balanced' | 'quality';
export type ModelTier = 'light' | 'standard' | 'heavy';

export const DEFAULT_ROUTING_MODE: RoutingMode = 'manual';
export const DEFAULT_ROUTING_PREFERENCE: RoutingPreference = 'balanced';

export function isRoutingMode(value: unknown): value is RoutingMode {
  return value === 'manual' || value === 'smart';
}

export function isRoutingPreference(
  value: unknown,
): value is RoutingPreference {
  return value === 'economy' || value === 'balanced' || value === 'quality';
}

/** Catálogo mínimo que o roteador precisa (compatível com AgentModelInfo). */
export type RoutableModel = {
  id: string;
  displayName?: string;
  parameters?: Array<{
    id: string;
    values: Array<{ value: string }>;
  }>;
};

export type RoutedModelSelection = {
  id: string;
  params?: Array<{ id: string; value: string }>;
};

export type ModelRoutingInput = {
  utterance: string;
  /** Intent do orquestrador (`implement`, `question`, `review`…). */
  intent?: string | null;
  preference: RoutingPreference;
  provider: AgentBackendId;
  models: readonly RoutableModel[];
  attachmentCount?: number;
  /** Retry manual de uma execução que falhou (não conta failover por cota). */
  retryAfterFailure?: boolean;
};

export type ModelRoutingDecision = {
  tier: ModelTier;
  /** Camada pelo texto, antes de aplicar a preferência. */
  baseTier: ModelTier;
  preference: RoutingPreference;
  provider: AgentBackendId;
  score: number;
  /** Sinais que pesaram, em linguagem natural (para o selo da UI). */
  signals: string[];
  /** Frase curta: “Camada pesada: …”. */
  reason: string;
  /** null = catálogo vazio; o chamador cai no modelo da mesa. */
  model: RoutedModelSelection | null;
  policyVersion: number;
};

const TIER_ORDER: readonly ModelTier[] = ['light', 'standard', 'heavy'];
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

const TIER_LABEL: Record<ModelTier, string> = {
  light: 'leve',
  standard: 'padrão',
  heavy: 'pesada',
};

const TIER_EFFORT: Record<ModelTier, (typeof EFFORT_ORDER)[number]> = {
  light: 'low',
  standard: 'medium',
  heavy: 'high',
};

const HEAVY_WORDS: Array<{ re: RegExp; label: string }> = [
  { re: /\brefator|\brefactor/, label: 'refatoração' },
  { re: /\barquitetur|\barchitectur|\bredesign/, label: 'arquitetura' },
  { re: /\bmigra(?:r|cao|coes|te|tion)\b/, label: 'migração' },
  { re: /\bseguranca\b|\bsecurity\b|\bvulnerab/, label: 'segurança' },
  { re: /\bautentica|\bauthenticat|\bcriptograf|\bencrypt/, label: 'autenticação' },
  { re: /race condition|\bdeadlock|\bconcorrenc|\bconcurren/, label: 'concorrência' },
  { re: /\bperformance\b|\botimiza|\boptimiz/, label: 'performance' },
  { re: /memory leak|vazamento de memoria/, label: 'vazamento de memória' },
  { re: /causa raiz|root cause|\binvestig/, label: 'investigação' },
  { re: /\breescrev|\brewrite\b|do zero|from scratch/, label: 'reescrita' },
  { re: /banco de dados|\bdatabase\b|\bschema\b/, label: 'banco de dados' },
];

const EASY_WORDS: Array<{ re: RegExp; label: string }> = [
  { re: /\btypo\b|erro de digitacao|\bortografia/, label: 'typo' },
  { re: /\brenomeia|\brenomear|\brename\b/, label: 'renomear' },
  { re: /texto d[oae]s? (?:botao|label|titulo|mensagem)|(?:muda|troca|altera)\w* o texto/, label: 'ajuste de texto' },
  { re: /\bajust\w* (?:a )?cor\b|\bcor d[oae]\b|\bpadding\b|\bmargin\b|\bmargem\b/, label: 'ajuste visual' },
  { re: /\bcomentario|\bcomment\b|\breadme\b|\bchangelog\b/, label: 'comentário/docs' },
  { re: /\bformata|\bformat\b|\blint\b/, label: 'formatação' },
];

const FILE_RE =
  /[\w./\\-]+\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|java|kt|cs|rb|php|vue|svelte|css|scss|json|ya?ml|md|sql)\b/gi;
const LIST_ITEM_RE = /^\s*(?:\d+[.)]|[-*•])\s+\S/gm;
const WIDE_SCOPE_RE =
  /todos os (?:arquivos|modulos|componentes|testes)|projeto inteiro|em todo o (?:projeto|codigo|repo)|whole (?:codebase|project|repo)|across the (?:codebase|repo)/;

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export type PromptScore = {
  score: number;
  signals: string[];
};

/** Pontua a complexidade do pedido. Positivo = mais pesado. */
export function scorePrompt(
  input: Pick<
    ModelRoutingInput,
    'utterance' | 'intent' | 'attachmentCount' | 'retryAfterFailure'
  >,
): PromptScore {
  const raw = input.utterance ?? '';
  const text = normalizeText(raw);
  const signals: string[] = [];
  let score = 0;

  const intent = input.intent ?? '';
  if (intent === 'question') {
    score -= 1;
    signals.push('pergunta/explicação');
  } else {
    score += 1;
  }

  const heavy = HEAVY_WORDS.filter((item) => item.re.test(text));
  if (heavy.length > 0) {
    score += Math.min(4, heavy.length * 2);
    signals.push(
      `${heavy
        .slice(0, 3)
        .map((item) => item.label)
        .join(', ')}`,
    );
  }

  const easy = EASY_WORDS.filter((item) => item.re.test(text));
  if (easy.length > 0) {
    score -= 2;
    signals.push(`${easy[0]!.label} (mudança pontual)`);
  }

  const files = new Set(
    (raw.match(FILE_RE) ?? []).map((item) => item.toLowerCase()),
  );
  if (files.size >= 4) {
    score += 2;
    signals.push(`${files.size} arquivos citados`);
  } else if (files.size >= 2) {
    score += 1;
    signals.push(`${files.size} arquivos citados`);
  }

  const listItems = (raw.match(LIST_ITEM_RE) ?? []).length;
  if (listItems >= 5) {
    score += 2;
    signals.push(`${listItems} passos listados`);
  } else if (listItems >= 3) {
    score += 1;
    signals.push(`${listItems} passos listados`);
  }

  if (WIDE_SCOPE_RE.test(text)) {
    score += 1;
    signals.push('escopo amplo');
  }

  const length = raw.trim().length;
  if (length > 1500) {
    score += 2;
    signals.push('pedido longo e detalhado');
  } else if (length > 600) {
    score += 1;
    signals.push('pedido detalhado');
  } else if (length > 0 && length < 60) {
    score -= 1;
    signals.push('pedido curto');
  }

  if (input.retryAfterFailure) {
    score += 1;
    signals.push('nova tentativa após falha');
  }

  return { score, signals };
}

export function tierFromScore(score: number): ModelTier {
  if (score <= 0) return 'light';
  if (score <= 3) return 'standard';
  return 'heavy';
}

/** Economizar desce uma camada; Qualidade sobe uma; Equilibrado mantém. */
export function applyPreference(
  tier: ModelTier,
  preference: RoutingPreference,
): ModelTier {
  const shift = preference === 'economy' ? -1 : preference === 'quality' ? 1 : 0;
  const index = Math.min(
    TIER_ORDER.length - 1,
    Math.max(0, TIER_ORDER.indexOf(tier) + shift),
  );
  return TIER_ORDER[index]!;
}

function isAutoModel(id: string): boolean {
  return id === 'auto' || id === 'auto-smart';
}

/** Classe do modelo pelo nome da família (haiku/mini = leve; opus/pro = pesado). */
export function classifyModel(model: RoutableModel): ModelTier {
  const key = `${model.id} ${model.displayName ?? ''}`.toLowerCase();
  if (/(?:^|[\s._-])(?:haiku|mini|flash|lite|nano|fast)(?:$|[\s._-])/.test(key)) {
    return 'light';
  }
  if (
    /(?:^|[\s._-])(?:opus|fable|ultra|pro|thinking)(?:$|[\s._-])/.test(key)
  ) {
    return 'heavy';
  }
  return 'standard';
}

function tierDistanceOrder(tier: ModelTier): ModelTier[] {
  if (tier === 'light') return ['light', 'standard', 'heavy'];
  if (tier === 'heavy') return ['heavy', 'standard', 'light'];
  return ['standard', 'light', 'heavy'];
}

function closestEffort(
  wanted: (typeof EFFORT_ORDER)[number],
  available: string[],
): string | null {
  const levels = available
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is (typeof EFFORT_ORDER)[number] =>
      (EFFORT_ORDER as readonly string[]).includes(value),
    );
  if (levels.length === 0) return null;
  const target = EFFORT_ORDER.indexOf(wanted);
  return [...levels].sort(
    (a, b) =>
      Math.abs(EFFORT_ORDER.indexOf(a) - target) -
        Math.abs(EFFORT_ORDER.indexOf(b) - target) ||
      EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b),
  )[0]!;
}

/**
 * Escolhe modelo e esforço para a camada. Catálogo na ordem do provider:
 * entre modelos da mesma classe vale o primeiro (os catálogos listam o mais
 * novo antes). Sem modelo na classe, usa a classe mais próxima; com só
 * modelos "auto" (Codex/Cursor Auto), mantém o modelo e ajusta o esforço.
 */
export function pickModelForTier(
  tier: ModelTier,
  models: readonly RoutableModel[],
): RoutedModelSelection | null {
  if (models.length === 0) return null;
  const named = models.filter((model) => !isAutoModel(model.id));
  const pool = named.length > 0 ? named : [...models];

  let chosen: RoutableModel | null = null;
  for (const candidate of tierDistanceOrder(tier)) {
    chosen = pool.find((model) => classifyModel(model) === candidate) ?? null;
    if (chosen) break;
  }
  chosen ??= pool[0] ?? null;
  if (!chosen) return null;

  const effort = chosen.parameters?.find((param) => param.id === 'effort');
  if (!effort) return { id: chosen.id };
  const value = closestEffort(
    TIER_EFFORT[tier],
    effort.values.map((item) => item.value),
  );
  return value
    ? { id: chosen.id, params: [{ id: 'effort', value }] }
    : { id: chosen.id };
}

export function routeModel(input: ModelRoutingInput): ModelRoutingDecision {
  const { score, signals } = scorePrompt(input);
  const baseTier = tierFromScore(score);
  const tier = applyPreference(baseTier, input.preference);
  const model = pickModelForTier(tier, input.models);

  const parts = [...signals];
  if (tier !== baseTier) {
    parts.push(
      input.preference === 'economy'
        ? 'preferência Economizar'
        : 'preferência Qualidade',
    );
  }
  const reason =
    parts.length > 0
      ? `Camada ${TIER_LABEL[tier]}: ${parts.join(' · ')}`
      : `Camada ${TIER_LABEL[tier]}: sem sinais fortes`;

  return {
    tier,
    baseTier,
    preference: input.preference,
    provider: input.provider,
    score,
    signals,
    reason,
    model,
    policyVersion: MODEL_ROUTING_POLICY_VERSION,
  };
}
