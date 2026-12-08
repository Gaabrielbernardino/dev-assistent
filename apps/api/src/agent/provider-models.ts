import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentBackendId } from './backend.js';
import {
  listCursorModels,
  type CursorModelInfo,
  type ModelSelection,
} from './cursor-models.js';
import { resolveBackendExecutable } from './backends/cli-status.js';
import { resolveBin } from './backends/cli-process.js';

const execFileAsync = promisify(execFile);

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

const CLAUDE_FALLBACK: AgentModelInfo[] = [
  withEffortLevels('claude-opus-4-5', 'Claude Opus 4.5', [
    'low',
    'medium',
    'high',
  ]),
  withEffortLevels('claude-sonnet-4-5', 'Claude Sonnet 4.5', [
    'low',
    'medium',
    'high',
  ]),
  withEffortLevels('claude-haiku-4-5', 'Claude Haiku 4.5', [
    'low',
    'medium',
    'high',
  ]),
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
  const { stdout } = await execFileAsync(command, args, {
    windowsHide: true,
    timeout: 25_000,
    maxBuffer: 2 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout ?? '';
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

/**
 * O CLI do Claude Code (`claude`) não possui subcomando `models` — passar
 * `models` como argumento posicional dispara um prompt real e retorna texto
 * conversacional. Usa catálogo curado diretamente.
 */
async function listClaudeModels(): Promise<ProviderModelsResult> {
  return {
    provider: 'claude-code',
    models: CLAUDE_FALLBACK,
    source: 'fallback',
  };
}

async function listCodexModels(): Promise<ProviderModelsResult> {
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
    const apiKey =
      process.env.CURSOR_API_KEY?.trim() ||
      null;
    const { models, source } = await listCursorModels(apiKey);
    return { provider, models, source };
  }
  if (provider === 'antigravity') return listAntigravityModels();
  if (provider === 'claude-code') return listClaudeModels();
  if (provider === 'codex') return listCodexModels();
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

export function sanitizePreferredSelection(
  preferred: ModelSelection | null | undefined,
  models: AgentModelInfo[],
): ModelSelection | null {
  if (!preferred?.id?.trim()) return null;
  const match = models.find((model) => model.id === preferred.id);
  if (!match) return null;
  const params = [...(preferred.params ?? [])];
  for (const definition of match.parameters ?? []) {
    const existing = params.find((item) => item.id === definition.id);
    if (existing) continue;
    const first = definition.values[0]?.value;
    if (first) params.push({ id: definition.id, value: first });
  }
  return params.length > 0
    ? { id: match.id, params }
    : { id: match.id };
}
