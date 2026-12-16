import {
  type AgentProgress,
  withAssistantText,
} from '../agent-progress.js';
import type { RunTokenUsage } from '../run-usage.js';

/**
 * Parsers NDJSON do Cursor Agent CLI (`agent --output-format stream-json`).
 * Formato alinhado ao stream do SDK / Claude-like (type + message/tool_call/result).
 */

type CursorContentBlock = {
  type?: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
};

type CursorStreamEvent = {
  type?: string;
  subtype?: string;
  status?: string;
  result?: string;
  text?: string;
  message?: string | { content?: CursorContentBlock[]; text?: string };
  tool_call?: {
    name?: string;
    status?: string;
    args?: Record<string, unknown>;
    input?: Record<string, unknown>;
  };
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    cache_write_tokens?: number;
    total_tokens?: number;
  };
  error?: string | { message?: string };
};

const TOOL_PHASE: Record<string, string> = {
  read: 'Lendo',
  write: 'Escrevendo',
  edit: 'Editando',
  shell: 'Rodando comando',
  bash: 'Rodando comando',
  grep: 'Buscando no código',
  glob: 'Buscando arquivos',
  delete: 'Removendo',
  semSearch: 'Buscando no código',
};

function tryParseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function shortPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').trim();
  if (!normalized) return filePath;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 3) return parts.join('/');
  return parts.slice(-3).join('/');
}

function pathFromArgs(
  args: Record<string, unknown> | undefined,
): string | null {
  if (!args) return null;
  for (const key of [
    'path',
    'filePath',
    'file_path',
    'target',
    'command',
    'pattern',
    'query',
  ]) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) {
      return key === 'command' || key === 'pattern' || key === 'query'
        ? value.trim().slice(0, 160)
        : shortPath(value.trim());
    }
  }
  return null;
}

function messageText(event: CursorStreamEvent): string {
  if (typeof event.text === 'string' && event.text.trim()) {
    return event.text.trim();
  }
  if (typeof event.result === 'string' && event.result.trim()) {
    return event.result.trim();
  }
  if (typeof event.message === 'string') return event.message.trim();
  if (event.message && typeof event.message === 'object') {
    if (typeof event.message.text === 'string') {
      return event.message.text.trim();
    }
    const blocks = event.message.content ?? [];
    return blocks
      .map((block) => (typeof block.text === 'string' ? block.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function mapUsage(
  raw: CursorStreamEvent['usage'] | null | undefined,
): RunTokenUsage | null {
  if (!raw) return null;
  const inputTokens = asNumber(raw.inputTokens ?? raw.input_tokens);
  const outputTokens = asNumber(raw.outputTokens ?? raw.output_tokens);
  const cacheReadTokens = asNumber(raw.cache_read_tokens);
  const cacheWriteTokens = asNumber(raw.cache_write_tokens);
  const totalTokens =
    asNumber(raw.total_tokens) ||
    inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  if (totalTokens <= 0) return null;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
  };
}

export function mapCursorProgressLine(
  stream: 'stdout' | 'stderr',
  line: string,
  previous: AgentProgress | null,
): AgentProgress | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const carry = (
    progress: AgentProgress,
    update?: { snapshot?: string | null },
  ) => withAssistantText(progress, previous, update);

  if (stream === 'stderr') {
    if (/^\s*$/.test(trimmed)) return null;
    return carry({
      phase: `Cursor: ${trimmed.slice(0, 160)}`,
      detail: previous?.detail ?? null,
      toolName: previous?.toolName ?? 'agent',
      lastEventAt: new Date().toISOString(),
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  const parsed = tryParseJson(trimmed);
  if (!parsed || typeof parsed !== 'object') return null;
  const event = parsed as CursorStreamEvent;
  const type = (event.type ?? '').toLowerCase();
  const now = new Date().toISOString();
  const baseCount = (previous?.eventCount ?? 0) + 1;

  if (type === 'error' || event.error) {
    const message =
      (typeof event.error === 'string' && event.error) ||
      (typeof event.error === 'object' && event.error?.message) ||
      messageText(event) ||
      'falha no agente';
    return carry({
      phase: `Cursor: ${message.slice(0, 160)}`,
      detail: message.slice(0, 400),
      toolName: previous?.toolName ?? 'agent',
      lastEventAt: now,
      eventCount: baseCount,
    });
  }

  if (type === 'system' || type === 'status') {
    const subtype = event.subtype || event.status || 'status';
    return carry({
      phase: `Cursor: ${String(subtype).slice(0, 80)}…`,
      detail: previous?.detail ?? null,
      toolName: 'agent',
      lastEventAt: now,
      eventCount: baseCount,
    });
  }

  if (type === 'tool_call' || type === 'tool_use') {
    const name =
      event.tool_call?.name ||
      (typeof event.message === 'object'
        ? event.message.content?.find((b) => b.type === 'tool_use')?.name
        : undefined) ||
      'tool';
    const verb =
      TOOL_PHASE[name.toLowerCase()] ??
      TOOL_PHASE[name] ??
      `Usando ${name}`;
    const detail =
      pathFromArgs(event.tool_call?.args || event.tool_call?.input) ??
      previous?.detail ??
      null;
    return carry({
      phase: `${verb}${detail ? ` ${detail}` : ''}…`,
      detail,
      toolName: name,
      lastEventAt: now,
      eventCount: baseCount,
    });
  }

  if (type === 'assistant' || type === 'thinking' || type === 'result') {
    const text = messageText(event);
    return carry(
      {
        phase:
          type === 'thinking'
            ? 'Cursor: pensando…'
            : type === 'result'
              ? 'Cursor: concluindo…'
              : 'Cursor: respondendo…',
        detail: text ? text.slice(0, 240) : (previous?.detail ?? null),
        toolName: previous?.toolName ?? 'agent',
        lastEventAt: now,
        eventCount: baseCount,
      },
      type === 'thinking' ? undefined : { snapshot: text || null },
    );
  }

  return null;
}

function lastResultText(stdout: string): string | null {
  let latest: string | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    const parsed = tryParseJson(trimmed);
    if (!parsed || typeof parsed !== 'object') continue;
    const event = parsed as CursorStreamEvent;
    const type = (event.type ?? '').toLowerCase();
    if (type === 'result' || type === 'assistant') {
      const text = messageText(event);
      if (text) latest = text;
    }
  }
  return latest;
}

export function extractCursorSummary(
  stdout: string,
  stderr: string,
): string | null {
  return lastResultText(stdout) || lastResultText(stderr);
}

export function extractCursorUsage(
  stdout: string,
  _stderr: string,
): RunTokenUsage | null {
  let latest: RunTokenUsage | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    const parsed = tryParseJson(trimmed);
    if (!parsed || typeof parsed !== 'object') continue;
    const event = parsed as CursorStreamEvent;
    const usage = mapUsage(event.usage);
    if (usage) latest = usage;
  }
  return latest;
}
