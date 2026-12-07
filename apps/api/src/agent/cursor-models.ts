export type ModelParam = { id: string; value: string };

export type ModelSelection = {
  id: string;
  params?: ModelParam[];
};

export type CursorModelInfo = {
  id: string;
  displayName: string;
  description?: string;
  parameters?: Array<{
    id: string;
    displayName?: string;
    values: Array<{ value: string; displayName?: string }>;
  }>;
};

const FALLBACK_MODELS: CursorModelInfo[] = [
  {
    id: 'auto-smart',
    displayName: 'Auto',
    description: 'Cursor Router escolhe o modelo (Cost / Balance / Intelligence).',
    parameters: [
      {
        id: 'optimize_for',
        displayName: 'Otimizar para',
        values: [
          { value: 'cost', displayName: 'Custo' },
          { value: 'balanced', displayName: 'Equilíbrio' },
          { value: 'intelligence', displayName: 'Inteligência' },
        ],
      },
    ],
  },
  {
    id: 'composer-2.5',
    displayName: 'Composer 2.5',
  },
];

const EFFORT_VALUE_RE =
  /^(low|medium|high|xhigh|x-high|extrahigh|extra[_-]?high|max|fast|minimal|none)$/i;
const OPTIMIZE_VALUES = new Set(['cost', 'balanced', 'intelligence']);
const EFFORT_LABEL: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  extrahigh: 'Extra High',
  max: 'Max',
  fast: 'Fast',
  minimal: 'Minimal',
  none: 'None',
};

function normalizeEffortToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '')
    .replace(/extra[_]?high/g, 'xhigh');
}

function isContextJunk(value: string, displayName?: string): boolean {
  const v = value.trim().toLowerCase();
  const d = (displayName || '').trim().toLowerCase();
  if (!v && !d) return true;
  // Janela de contexto: 256K, 300k, 1M, etc.
  if (/^\d+(\.\d+)?\s*[km]$/i.test(v) || /^\d+(\.\d+)?\s*[km]$/i.test(d)) {
    return true;
  }
  if (/^\d+$/.test(v)) return true;
  return false;
}

/** Converte valor da API em effort canônico (inclui Fast). */
function toEffortValue(
  value: string,
  displayName?: string,
): { value: string; displayName: string } | null {
  if (isContextJunk(value, displayName)) return null;

  const v = value.trim().toLowerCase();
  const d = (displayName || '').trim().toLowerCase();
  const token = normalizeEffortToken(displayName || value);

  // Fast às vezes vem como boolean true / param separado.
  if (d === 'fast' || token === 'fast' || v === 'fast') {
    if (v === 'false') return null;
    return { value: 'fast', displayName: 'Fast' };
  }
  if (v === 'true' && (d.includes('fast') || token.includes('fast'))) {
    return { value: 'fast', displayName: 'Fast' };
  }
  if (v === 'true' || v === 'false') return null;

  if (!EFFORT_VALUE_RE.test(token) && !EFFORT_VALUE_RE.test(v)) return null;
  const canonical = normalizeEffortToken(
    EFFORT_VALUE_RE.test(token) ? token : v,
  );
  const key = canonical === 'extrahigh' ? 'xhigh' : canonical;
  return {
    value: key,
    displayName: EFFORT_LABEL[key] || displayName?.trim() || value.trim(),
  };
}

function isEffortParam(id: string, displayName?: string): boolean {
  const key = `${id} ${displayName || ''}`.toLowerCase();
  return (
    key.includes('effort') ||
    key.includes('reasoning') ||
    key.includes('fast') ||
    id === 'optimize_for' ||
    key.includes('optimize')
  );
}

/**
 * Mantém só effort (Low…Fast) e optimize_for.
 * Remove context (256K…), booleanos soltos e outros ruídos da API.
 */
export function sanitizeModelParameters(
  parameters: CursorModelInfo['parameters'],
): CursorModelInfo['parameters'] {
  if (!parameters?.length) return undefined;

  const optimizeValues: Array<{ value: string; displayName?: string }> = [];
  const effortValues: Array<{ value: string; displayName: string }> = [];
  const seenEffort = new Set<string>();

  for (const parameter of parameters) {
    if (!isEffortParam(parameter.id, parameter.displayName)) continue;
    const isOptimize =
      parameter.id === 'optimize_for' ||
      (parameter.displayName || '').toLowerCase().includes('optimize');

    for (const item of parameter.values ?? []) {
      if (isOptimize) {
        const raw = item.value.trim().toLowerCase();
        if (OPTIMIZE_VALUES.has(raw)) {
          optimizeValues.push({
            value: raw,
            displayName: item.displayName,
          });
        }
        continue;
      }
      const mapped = toEffortValue(item.value, item.displayName);
      if (!mapped || seenEffort.has(mapped.value)) continue;
      seenEffort.add(mapped.value);
      effortValues.push(mapped);
    }
  }

  const result: NonNullable<CursorModelInfo['parameters']> = [];
  if (optimizeValues.length > 0) {
    result.push({
      id: 'optimize_for',
      displayName: 'Otimizar para',
      values: optimizeValues,
    });
  }
  if (effortValues.length > 0) {
    const order = ['low', 'medium', 'high', 'xhigh', 'max', 'fast', 'minimal', 'none'];
    effortValues.sort(
      (a, b) => order.indexOf(a.value) - order.indexOf(b.value),
    );
    result.push({
      id: 'effort',
      displayName: 'Nível',
      values: effortValues,
    });
  }

  return result.length > 0 ? result : undefined;
}

function sanitizeSelection(
  raw: ModelSelection | null | undefined,
): ModelSelection | null {
  if (!raw || typeof raw.id !== 'string') return null;
  const id = raw.id.trim();
  if (!id) return null;
  const params = Array.isArray(raw.params)
    ? raw.params
        .filter(
          (item): item is ModelParam =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            typeof item.value === 'string' &&
            item.id.trim().length > 0 &&
            item.value.trim().length > 0,
        )
        .map((item) => ({ id: item.id.trim(), value: item.value.trim() }))
    : undefined;
  return params && params.length > 0 ? { id, params } : { id };
}

function withRequiredParams(
  model: CursorModelInfo,
  selection: ModelSelection,
): ModelSelection {
  const params = [...(selection.params ?? [])];
  for (const definition of model.parameters ?? []) {
    const existing = params.find((item) => item.id === definition.id);
    if (existing) continue;
    const first = definition.values[0]?.value;
    if (first) {
      params.push({ id: definition.id, value: first });
    }
  }
  return params.length > 0 ? { id: selection.id, params } : { id: selection.id };
}

export async function listCursorModels(
  apiKey?: string | null,
): Promise<{ models: CursorModelInfo[]; source: 'live' | 'fallback' }> {
  const key = apiKey?.trim();
  if (!key) {
    return { models: FALLBACK_MODELS, source: 'fallback' };
  }

  try {
    const { Cursor } = await import('@cursor/sdk');
    const listed = await Cursor.models.list({ apiKey: key });
    const models: CursorModelInfo[] = (listed ?? []).map((item) => {
      const rawParams = Array.isArray(item.parameters)
        ? item.parameters.map((parameter) => ({
            id: String(parameter.id),
            displayName:
              typeof parameter.displayName === 'string'
                ? parameter.displayName
                : undefined,
            values: Array.isArray(parameter.values)
              ? parameter.values.map((value) => ({
                  value: String(value.value),
                  displayName:
                    typeof value.displayName === 'string'
                      ? value.displayName
                      : undefined,
                }))
              : [],
          }))
        : undefined;
      return {
        id: String(item.id),
        displayName: String(item.displayName || item.id),
        description:
          typeof item.description === 'string' ? item.description : undefined,
        parameters: sanitizeModelParameters(rawParams),
      };
    });

    if (models.length === 0) {
      return { models: FALLBACK_MODELS, source: 'fallback' };
    }
    return { models, source: 'live' };
  } catch {
    return { models: FALLBACK_MODELS, source: 'fallback' };
  }
}

/**
 * Resolve a seleção efetiva: preferência da mesa → Auto (se disponível) →
 * CURSOR_MODEL → composer-2.5 / primeiro do catálogo.
 */
export async function resolveModelSelection(input: {
  preferred?: ModelSelection | null;
  apiKey?: string | null;
}): Promise<ModelSelection> {
  const { models } = await listCursorModels(input.apiKey);
  const preferred = sanitizeSelection(input.preferred);

  if (preferred) {
    const match = models.find((model) => model.id === preferred.id);
    if (match) {
      return withRequiredParams(match, preferred);
    }
  }

  const auto = models.find((model) => model.id === 'auto-smart');
  if (auto) {
    return withRequiredParams(auto, {
      id: 'auto-smart',
      params: [{ id: 'optimize_for', value: 'balanced' }],
    });
  }

  const envId = process.env.CURSOR_MODEL?.trim();
  if (envId) {
    const match = models.find((model) => model.id === envId);
    if (match) return withRequiredParams(match, { id: envId });
    return { id: envId };
  }

  const composer = models.find((model) => model.id === 'composer-2.5');
  if (composer) return { id: composer.id };

  const first = models[0];
  return first ? withRequiredParams(first, { id: first.id }) : { id: 'auto' };
}

export function selectionLabel(
  selection: ModelSelection | null | undefined,
  models: CursorModelInfo[],
): string {
  if (!selection?.id) return 'Auto';
  const model = models.find((item) => item.id === selection.id);
  const name = model?.displayName || selection.id;
  if (selection.id === 'auto-smart') {
    const optimize = selection.params?.find((item) => item.id === 'optimize_for');
    const value = optimize?.value;
    const label =
      value === 'cost'
        ? 'Custo'
        : value === 'intelligence'
          ? 'Inteligência'
          : 'Equilíbrio';
    return `Auto · ${label}`;
  }
  return name;
}
