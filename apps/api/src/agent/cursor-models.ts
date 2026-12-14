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

/**
 * Catálogo Cursor via CLI (`agent --list-models`). Fallback curado se o CLI
 * falhar. `CURSOR_LIVE_MODELS=0` força só o fallback.
 */
export async function listCursorModels(_apiKey?: string | null): Promise<{
  models: CursorModelInfo[];
  source: 'live' | 'fallback';
}> {
  const liveOff =
    process.env.CURSOR_LIVE_MODELS === '0' ||
    process.env.CURSOR_LIVE_MODELS?.toLowerCase() === 'off';
  if (!liveOff) {
    try {
      const { resolveBackendExecutable } = await import(
        './backends/cli-status.js'
      );
      const { resolveBin } = await import('./backends/cli-process.js');
      const { toSpawnableCli } = await import('./backends/spawnable-cli.js');
      const { silentExecSpawnable } = await import('./backends/silent-exec.js');
      const { envWithoutCursorApiKey } = await import(
        './backends/cli-auth.js'
      );
      const bin =
        (await resolveBackendExecutable('cursor')) ||
        resolveBin(['CURSOR_AGENT_BIN', 'AGENT_BIN'], 'agent');
      // Prefer --list-models (Cursor/Grok Agent CLI); cai em `models` se preciso.
      for (const args of [['--list-models'], ['models']] as string[][]) {
        const spawnable = toSpawnableCli(bin, args);
        const result = await silentExecSpawnable(spawnable, {
          timeoutMs: 15_000,
          maxBuffer: 2_000_000,
          env: envWithoutCursorApiKey(),
        });
        const text = `${result.stdout}\n${result.stderr}`;
        const live = parseCursorModelsOutput(text);
        if (live.length > 0) {
          return {
            models: withAutoSmartFirst(live),
            source: 'live',
          };
        }
      }
    } catch {
      // CLI ausente ou sem subcomando models
    }
  }
  return { models: FALLBACK_MODELS, source: 'fallback' };
}

function displayNameFromModelId(id: string): string {
  if (id === 'default' || id === 'auto' || id === 'auto-smart') return 'Auto';
  // claude-opus-5-5 → claude-opus-5.5 (versão com ponto)
  const normalized = id.replace(/(\d+)-(\d+)(?=-|$)/g, '$1.$2');
  return normalized
    .split('-')
    .map((part) => {
      if (/^\d+(\.\d+)*$/.test(part)) return part;
      if (/^(gpt|glm)$/i.test(part)) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function withAutoSmartFirst(models: CursorModelInfo[]): CursorModelInfo[] {
  const auto = FALLBACK_MODELS.find((item) => item.id === 'auto-smart');
  const rest = models.filter(
    (item) =>
      item.id !== 'auto-smart' &&
      item.id !== 'auto' &&
      item.id !== 'default',
  );
  return auto ? [auto, ...rest] : rest;
}

/** Exportado para testes — parse de `agent --list-models`. */
export function parseCursorModelsOutput(text: string): CursorModelInfo[] {
  const models: CursorModelInfo[] = [];
  const seen = new Set<string>();

  const push = (id: string, displayName?: string) => {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (/^(available|models|default|model|id|name)$/i.test(trimmed)) return;
    seen.add(trimmed);
    models.push({
      id: trimmed,
      displayName: displayName?.trim() || displayNameFromModelId(trimmed),
    });
  };

  const tryRows = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const row = item as {
        id?: string;
        model?: string;
        displayName?: string;
        name?: string;
      };
      const id = String(row.id || row.model || '').trim();
      if (!id) continue;
      push(id, String(row.displayName || row.name || id));
    }
  };

  try {
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start >= 0 && end > start) {
      tryRows(JSON.parse(text.slice(start, end + 1)));
    }
  } catch {
    // ignore
  }

  if (models.length === 0) {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // `* grok-4.7 (default)` ou `- claude-opus-5-5`
      const bullet = trimmed.match(
        /^[-*]\s+(\S+?)(?:\s+\((?:default|current)\))?$/i,
      );
      if (bullet?.[1]) {
        push(bullet[1]);
        continue;
      }
      // `Default model: grok-4.7`
      const def = trimmed.match(/^Default model:\s+(\S+)/i);
      if (def?.[1]) {
        push(def[1]);
      }
    }
  }

  return models.map((model) => ({
    ...model,
    parameters: sanitizeModelParameters(model.parameters),
  }));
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
