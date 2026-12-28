import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentBackendId } from './backend.js';
import {
  listCursorModels,
  type CursorModelInfo,
  type ModelSelection,
} from './cursor-models.js';
import { probeOllama } from './ollama-client.js';
import {
  resolveBackendExecutable,
} from './backends/cli-status.js';
import { resolveBin } from './backends/cli-process.js';
import { toSpawnableCli } from './backends/spawnable-cli.js';
import { silentExecSpawnable } from './backends/silent-exec.js';

export type AgentModelInfo = CursorModelInfo;

export type ProviderModelsResult = {
  provider: AgentBackendId;
  models: AgentModelInfo[];
  source: 'live' | 'fallback' | 'none';
};

const EFFORT_SUFFIX = /(low|medium|high|xhigh|max)$/i;
const EFFORT_IN_NAME = /\((Low|Medium|High|XHigh|Max)\)\s*$/i;

const EFFORT_LABEL: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

const DEFAULT_EFFORTS = ['low', 'medium', 'high'] as const;
const FULL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/**
 * Catálogo curado (fallback). Preferimos o cache local do Claude Code
 * em `~/.claude/cache/model-catalog/` quando existir.
 */
const CLAUDE_FALLBACK: AgentModelInfo[] = [
  withEffortLevels('claude-opus-5-5', 'Claude Opus 5.5', [...FULL_EFFORTS]),
  withEffortLevels('claude-sonnet-5-5', 'Claude Sonnet 5.5', [...FULL_EFFORTS]),
  withEffortLevels('claude-fable-5-2', 'Claude Fable 5.2', [...FULL_EFFORTS]),
  withEffortLevels('claude-haiku-5-5', 'Claude Haiku 5.5', [...FULL_EFFORTS]),
  withEffortLevels('claude-fable-5-1', 'Claude Fable 5.1', [...FULL_EFFORTS]),
  withEffortLevels('claude-opus-5', 'Claude Opus 5', [...FULL_EFFORTS]),
  withEffortLevels('claude-sonnet-5', 'Claude Sonnet 5', [...FULL_EFFORTS]),
  withEffortLevels('claude-fable-5', 'Claude Fable 5', [...FULL_EFFORTS]),
  withEffortLevels('claude-opus-4-8', 'Claude Opus 4.8', [...FULL_EFFORTS]),
  withEffortLevels('claude-opus-4-7', 'Claude Opus 4.7', [...FULL_EFFORTS]),
  withEffortLevels('claude-opus-4-6', 'Claude Opus 4.6', [
    'low',
    'medium',
    'high',
    'max',
  ]),
  withEffortLevels('claude-sonnet-4-6', 'Claude Sonnet 4.6', [
    'low',
    'medium',
    'high',
    'max',
  ]),
  withEffortLevels('claude-opus-4-5', 'Claude Opus 4.5', [...DEFAULT_EFFORTS]),
  withEffortLevels('claude-sonnet-4-5', 'Claude Sonnet 4.5', [
    ...DEFAULT_EFFORTS,
  ]),
  withEffortLevels('claude-haiku-4-5', 'Claude Haiku 4.5', [...DEFAULT_EFFORTS]),
];

/**
 * Conta ChatGPT (OAuth) do Codex só aceita o modelo padrão da conta —
 * `--model gpt-5.1-codex` etc. falha com "not supported when using Codex
 * with a ChatGPT account". A mesa oferece `auto` (sem --model) + effort.
 * Contas API Key podem listar modelos live via `codex models`.
 */
const CODEX_FALLBACK: AgentModelInfo[] = [
  withEffortLevels('auto', 'Padrão da conta', ['low', 'medium', 'high']),
];

const ANTIGRAVITY_FALLBACK: AgentModelInfo[] = [
  withEffortLevels('gemini-4-neon', 'Gemini 4 Neon', [
    'low',
    'medium',
    'high',
    'xhigh',
  ]),
  withEffortLevels('gemini-4-carbon', 'Gemini 4 Carbon', [
    'low',
    'medium',
    'high',
  ]),
  withEffortLevels('claude-sonnet-5-5', 'Claude Sonnet 5.5', [
    'low',
    'medium',
    'high',
  ]),
  withEffortLevels('claude-opus-5-5', 'Claude Opus 5.5', [
    'low',
    'medium',
    'high',
  ]),
];

function withEffortLevels(
  id: string,
  displayName: string,
  levels: string[],
): AgentModelInfo {
  return {
    id,
    displayName,
    parameters: [
      {
        id: 'effort',
        displayName: 'Nível',
        values: levels.map((value) => ({
          value,
          displayName: EFFORT_LABEL[value] ?? value,
        })),
      },
    ],
  };
}

/** Agrupa `family-high` + "Family (High)" em um modelo com param effort. */
export function groupModelsByEffort(
  rows: Array<{ id: string; displayName: string }>,
): AgentModelInfo[] {
  type Bucket = {
    baseId: string;
    displayName: string;
    levels: Map<string, string>;
  };
  const buckets = new Map<string, Bucket>();
  const standalone: AgentModelInfo[] = [];

  for (const row of rows) {
    const id = row.id.trim();
    if (!id) continue;
    const suffixMatch = id.match(/-?(low|medium|high|xhigh|max)$/i);
    const nameMatch = row.displayName.match(EFFORT_IN_NAME);
    const level = (suffixMatch?.[1] || nameMatch?.[1] || '').toLowerCase();

    if (!level || !EFFORT_SUFFIX.test(level)) {
      standalone.push({
        id,
        displayName: row.displayName.trim() || id,
      });
      continue;
    }

    let baseId = id;
    if (suffixMatch && id.toLowerCase().endsWith(`-${level}`)) {
      baseId = id.slice(0, -(level.length + 1));
    } else if (suffixMatch && id.toLowerCase().endsWith(level)) {
      baseId = id.slice(0, -level.length).replace(/-+$/, '');
    }
    if (!baseId) {
      standalone.push({ id, displayName: row.displayName.trim() || id });
      continue;
    }

    const familyName = (
      row.displayName.replace(EFFORT_IN_NAME, '').trim() || baseId
    ).replace(/\s+/g, ' ');
    const bucket = buckets.get(baseId) ?? {
      baseId,
      displayName: familyName,
      levels: new Map<string, string>(),
    };
    if (!bucket.displayName || bucket.displayName === baseId) {
      bucket.displayName = familyName;
    }
    bucket.levels.set(level, id);
    buckets.set(baseId, bucket);
  }

  const grouped: AgentModelInfo[] = [...buckets.values()].map((bucket) => {
    const order = ['low', 'medium', 'high', 'xhigh', 'max'];
    const values = [...bucket.levels.keys()]
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((value) => ({
        value,
        displayName: EFFORT_LABEL[value] ?? value,
      }));
    return {
      id: bucket.baseId,
      displayName: bucket.displayName,
      parameters: [
        {
          id: 'effort',
          displayName: 'Nível',
          values,
        },
      ],
    };
  });

  return [...grouped, ...standalone].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, 'pt-BR'),
  );
}

const VALID_MODEL_ID_RE = /^[a-z0-9][a-z0-9._:/-]{1,79}$/i;
const MODEL_ID_HAS_STRUCTURE_RE = /[-._:/0-9]/;
const SENTENCE_END_RE = /[.!?]$/;

function isValidModelRow(id: string, displayName: string): boolean {
  if (!id || !displayName) return false;
  if (!VALID_MODEL_ID_RE.test(id)) return false;
  if (!MODEL_ID_HAS_STRUCTURE_RE.test(id)) return false;
  if (displayName.length > 80) return false;
  if (SENTENCE_END_RE.test(displayName)) return false;
  if (/["'“”]/.test(displayName)) return false;
  return true;
}

export function parseAgyModelsOutput(text: string): AgentModelInfo[] {
  const rows: Array<{ id: string; displayName: string }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^fetching/i.test(line) || /^usage:/i.test(line)) continue;
    let id = '';
    let displayName = '';
    const tab = line.indexOf('\t');
    if (tab >= 0) {
      id = line.slice(0, tab).trim();
      displayName = line.slice(tab + 1).trim();
    } else {
      const parts = line.split(/\s{2,}/);
      if (parts.length >= 2) {
        id = parts[0]!.trim();
        displayName = parts.slice(1).join(' ').trim();
      }
    }
    if (isValidModelRow(id, displayName)) {
      rows.push({ id, displayName });
    }
  }
  return groupModelsByEffort(rows);
}

async function runCliStdout(
  command: string,
  args: string[],
): Promise<string> {
  const spawnable = toSpawnableCli(command, args);
  const result = await silentExecSpawnable(spawnable, {
    timeoutMs: 25_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return result.stdout ?? '';
}

async function listAntigravityModels(): Promise<ProviderModelsResult> {
  const bin =
    (await resolveBackendExecutable('antigravity')) ||
    resolveBin(['ANTIGRAVITY_BIN', 'AGY_BIN'], 'agy');
  try {
    const text = await runCliStdout(bin, ['models']);
    const models = parseAgyModelsOutput(text);
    if (models.length === 0) {
      return {
        provider: 'antigravity',
        models: ANTIGRAVITY_FALLBACK,
        source: 'fallback',
      };
    }
    return { provider: 'antigravity', models, source: 'live' };
  } catch {
    return {
      provider: 'antigravity',
      models: ANTIGRAVITY_FALLBACK,
      source: 'fallback',
    };
  }
}

type ClaudeCatalogModel = {
  id?: string;
  name?: string;
  short_name?: string;
  section?: string;
  thinking?: {
    effort_options?: Array<{ id?: string; name?: string }>;
  };
  runtime?: {
    effort_levels?: string[];
  };
};

type ClaudeCatalogFile = {
  catalog?: {
    config?: {
      models?: ClaudeCatalogModel[];
    };
  };
};

function normalizeEffortLevels(raw: string[] | undefined): string[] {
  const levels = (raw ?? [])
    .map((item) => item.trim().toLowerCase())
    .filter((item) => EFFORT_SUFFIX.test(item));
  if (levels.length === 0) return [...DEFAULT_EFFORTS];
  const order = ['low', 'medium', 'high', 'xhigh', 'max'];
  return order.filter((level) => levels.includes(level));
}

function displayNameForClaude(model: ClaudeCatalogModel): string {
  const name = model.name?.trim();
  if (name) {
    return name.toLowerCase().startsWith('claude') ? name : `Claude ${name}`;
  }
  const short = model.short_name?.trim();
  if (short) return `Claude ${short}`;
  return model.id?.trim() || 'Claude';
}

/** Lê o catálogo que o próprio Claude Code baixa em cache. */
export function parseClaudeModelCatalog(
  raw: string,
): AgentModelInfo[] {
  let parsed: ClaudeCatalogFile;
  try {
    parsed = JSON.parse(raw) as ClaudeCatalogFile;
  } catch {
    return [];
  }
  const rows = parsed.catalog?.config?.models ?? [];
  const main: AgentModelInfo[] = [];
  const overflow: AgentModelInfo[] = [];

  for (const row of rows) {
    const id = row.id?.trim();
    if (!id) continue;
    const fromOptions = row.thinking?.effort_options
      ?.map((item) => item.id?.trim() || '')
      .filter(Boolean);
    const levels = normalizeEffortLevels(
      fromOptions && fromOptions.length > 0
        ? fromOptions
        : row.runtime?.effort_levels,
    );
    const entry = withEffortLevels(id, displayNameForClaude(row), levels);
    if (row.section === 'overflow') overflow.push(entry);
    else main.push(entry);
  }

  return [...main, ...overflow];
}

async function readClaudeModelCatalogFromDisk(): Promise<AgentModelInfo[]> {
  const dir = path.join(os.homedir(), '.claude', 'cache', 'model-catalog');
  let files: string[];
  try {
    files = (await fs.readdir(dir))
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
  if (files.length === 0) return [];

  const withMtime = await Promise.all(
    files.map(async (file) => {
      try {
        const stat = await fs.stat(file);
        return { file, mtime: stat.mtimeMs };
      } catch {
        return null;
      }
    }),
  );
  const newest = withMtime
    .filter((item): item is { file: string; mtime: number } => item !== null)
    .sort((a, b) => b.mtime - a.mtime)[0];
  if (!newest) return [];

  try {
    const raw = await fs.readFile(newest.file, 'utf8');
    return parseClaudeModelCatalog(raw);
  } catch {
    return [];
  }
}

/**
 * O CLI do Claude Code (`claude`) não possui subcomando `models` — passar
 * `models` como argumento posicional dispara um prompt real. Preferimos o
 * cache local `~/.claude/cache/model-catalog/` e caímos no catálogo curado.
 */
async function listClaudeModels(): Promise<ProviderModelsResult> {
  const live = await readClaudeModelCatalogFromDisk();
  if (live.length > 0) {
    return { provider: 'claude-code', models: live, source: 'live' };
  }
  return {
    provider: 'claude-code',
    models: CLAUDE_FALLBACK,
    source: 'fallback',
  };
}

async function listCodexModels(): Promise<ProviderModelsResult> {
  // Conta ChatGPT só aceita o modelo padrão — não vale spawnar `codex models`
  // (flash de console no Windows). Live só com opt-in.
  if (process.env.CODEX_LIVE_MODELS !== '1') {
    return { provider: 'codex', models: CODEX_FALLBACK, source: 'fallback' };
  }
  const bin =
    (await resolveBackendExecutable('codex')) ||
    resolveBin(['CODEX_BIN'], 'codex');
  try {
    const text = await runCliStdout(bin, ['models']);
    const models = parseAgyModelsOutput(text);
    if (models.length > 0) {
      return { provider: 'codex', models, source: 'live' };
    }
  } catch {
    // CLI ausente ou sem subcomando models
  }
  return { provider: 'codex', models: CODEX_FALLBACK, source: 'fallback' };
}

export async function listProviderModels(
  provider: AgentBackendId,
): Promise<ProviderModelsResult> {
  if (provider === 'cursor') {
    const { models, source } = await listCursorModels(null);
    return { provider, models, source };
  }
  if (provider === 'antigravity') return listAntigravityModels();
  if (provider === 'claude-code') return listClaudeModels();
  if (provider === 'codex') return listCodexModels();
  if (provider === 'ollama') {
    const { running, models } = await probeOllama();
    return {
      provider,
      models,
      source: running ? 'live' : 'none',
    };
  }
  return { provider, models: [], source: 'none' };
}

export function effortFromSelection(
  selection: ModelSelection | null | undefined,
): string | null {
  const raw = selection?.params?.find((item) => item.id === 'effort')?.value;
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  return EFFORT_SUFFIX.test(value) ? value : null;
}

/** Flags CLI comuns a partir da seleção da mesa. */
export function cliModelFlags(
  selection: ModelSelection | null | undefined,
): { model: string | null; effort: string | null } {
  const id = selection?.id?.trim() || null;
  if (!id || id === 'auto' || id === 'auto-smart') {
    return { model: null, effort: effortFromSelection(selection) };
  }
  return { model: id, effort: effortFromSelection(selection) };
}

/**
 * Valida a seleção contra o catálogo do provider.
 * Descarta params que o modelo não declara (ex.: --effort em claude-sonnet-3-5)
 * e valores fora da lista permitida.
 */
export function sanitizePreferredSelection(
  preferred: ModelSelection | null | undefined,
  models: AgentModelInfo[],
): ModelSelection | null {
  if (!preferred?.id?.trim()) return null;
  const match = models.find((model) => model.id === preferred.id);
  if (!match) return null;
  const params: Array<{ id: string; value: string }> = [];
  for (const definition of match.parameters ?? []) {
    const existing = preferred.params?.find(
      (item) => item.id === definition.id,
    );
    const allowed = new Set(
      definition.values.map((item) => item.value.trim().toLowerCase()),
    );
    const candidate = existing?.value?.trim() ?? '';
    if (candidate && allowed.has(candidate.toLowerCase())) {
      params.push({ id: definition.id, value: candidate });
      continue;
    }
    const first = definition.values[0]?.value;
    if (first) params.push({ id: definition.id, value: first });
  }
  // Não reaproveita params órfãos (ex.: effort quando o modelo não tem o param).
  return params.length > 0
    ? { id: match.id, params }
    : { id: match.id };
}

/**
 * Flags CLI só com effort se o catálogo do provider permitir esse param.
 * Sem catálogo, omite effort quando o id parece modelo “nu” sem níveis.
 */
export function cliModelFlagsForCatalog(
  selection: ModelSelection | null | undefined,
  models: AgentModelInfo[],
): { model: string | null; effort: string | null } {
  const sanitized = sanitizePreferredSelection(selection, models);
  if (sanitized) return cliModelFlags(sanitized);
  // Seleção fora do catálogo: nunca manda --effort (agy rejeita em modelos antigos).
  const id = selection?.id?.trim() || null;
  if (!id || id === 'auto' || id === 'auto-smart') {
    return { model: null, effort: null };
  }
  return { model: id, effort: null };
}
