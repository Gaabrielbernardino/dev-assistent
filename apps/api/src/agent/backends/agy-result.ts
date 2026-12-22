import {
  type AgentProgress,
  withAssistantText,
} from '../agent-progress.js';
import type { RunTokenUsage } from '../run-usage.js';

export type AgyUsageRaw = {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  total_tokens?: number;
};

export type AgyJsonResult = {
  conversation_id?: string;
  status?: string;
  response?: string;
  duration_seconds?: number;
  num_turns?: number;
  usage?: AgyUsageRaw;
  error?: string;
};

type AgyStreamEvent = {
  event?: string;
  result?: AgyJsonResult;
  step_update?: {
    state?: string;
    step_type?: string;
    tool_name?: string;
    text_delta?: string;
    tool_info?: {
      name?: string;
      parameters?: Record<string, unknown>;
      output?: string;
    };
  };
};

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Extrai o último objeto JSON de stdout (agy --output-format json). */
export function parseAgyJson(stdout: string): AgyJsonResult | null {
  const text = stdout.trim();
  if (!text) return null;

  const direct = tryParseJson(text);
  if (direct && typeof direct === 'object') {
    return direct as AgyJsonResult;
  }

  const start = text.lastIndexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const sliced = tryParseJson(text.slice(start, end + 1));
  if (sliced && typeof sliced === 'object') {
    return sliced as AgyJsonResult;
  }
  return null;
}

/** Último evento `result` do NDJSON (agy --output-format stream-json). */
export function parseAgyStreamResult(stdout: string): AgyJsonResult | null {
  let latest: AgyJsonResult | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    const parsed = tryParseJson(trimmed);
    if (!parsed || typeof parsed !== 'object') continue;
    const event = parsed as AgyStreamEvent;
    if (event.event === 'result' && event.result) {
      latest = event.result;
    }
  }
  return latest;
}

export function mapAgyUsage(raw: AgyUsageRaw | null | undefined): RunTokenUsage | null {
  if (!raw) return null;
  const inputTokens = asNumber(raw.input_tokens);
  const outputTokens = asNumber(raw.output_tokens);
  const cacheReadTokens = asNumber(raw.cache_read_tokens);
  const cacheWriteTokens = asNumber(raw.cache_write_tokens);
  const reasoningTokens = asNumber(raw.thinking_tokens);
  const totalTokens =
    asNumber(raw.total_tokens) ||
    inputTokens +
      outputTokens +
      cacheReadTokens +
      cacheWriteTokens +
      reasoningTokens;
  if (totalTokens <= 0) return null;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    reasoningTokens: reasoningTokens > 0 ? reasoningTokens : undefined,
  };
}

function summaryFromResult(parsed: AgyJsonResult | null): string | null {
  if (!parsed) return null;
  const response =
    typeof parsed.response === 'string' ? parsed.response.trim() : '';
  const error =
    typeof parsed.error === 'string' ? parsed.error.trim() : '';
  // Resposta parcial + erro (ex.: cota third-party): mantém os dois, para o
  // failover enxergar o erro mesmo quando houve texto antes.
  if (response && error) return `${response}\n\n${error}`;
  return response || error || null;
}

export function extractAgySummary(stdout: string, stderr: string): string | null {
  return (
    summaryFromResult(parseAgyStreamResult(stdout)) ||
    summaryFromResult(parseAgyJson(stdout)) ||
    summaryFromResult(parseAgyJson(stderr))
  );
}

export function extractAgyUsage(stdout: string, stderr: string): RunTokenUsage | null {
  const fromStream = parseAgyStreamResult(stdout);
  if (fromStream?.usage) return mapAgyUsage(fromStream.usage);
  const parsed = parseAgyJson(stdout) || parseAgyJson(stderr);
  return mapAgyUsage(parsed?.usage);
}

function commandFromToolInfo(
  toolInfo: { parameters?: Record<string, unknown> } | undefined,
): string | null {
  const params = toolInfo?.parameters;
  if (!params) return null;
  for (const key of ['CommandLine', 'command', 'cmd', 'Command']) {
    const value = params[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Mensagens de stderr do agy sobre background tasks → texto claro na mesa. */
export function mapAgyIdleBackgroundLine(line: string): AgentProgress | null {
  const lower = line.toLowerCase();
  if (
    !lower.includes('background task') &&
    !lower.includes('print timeout') &&
    !lower.includes('agy_error')
  ) {
    return null;
  }

  const taskMatch =
    line.match(/\(([^)]+),\s*running\s+\d+s\)/i) ||
    line.match(/description":"([^"]+)"/i);
  const task = taskMatch?.[1]?.trim();

  if (lower.includes('print timeout') || lower.includes('deadline')) {
    const midTurn = lower.includes('turn still in progress') || lower.includes('partial');
    return {
      phase: midTurn
        ? 'Antigravity: tempo esgotado no meio do turno'
        : 'Antigravity: tempo esgotado aguardando ação do usuário',
      detail: midTurn
        ? 'O turn ainda estava em andamento (resposta parcial). Aumente ANTIGRAVITY_PRINT_TIMEOUT ou continue com failover.'
        : task
          ? `Tarefa: ${task}. Se o navegador não abriu, rode o comando no terminal.`
          : 'Login/OAuth não concluído a tempo. Reenvie ou autentique no terminal.',
      toolName: 'antigravity',
      lastEventAt: new Date().toISOString(),
      eventCount: 0,
    };
  }

  if (!/https?:\/\//i.test(line)) {
    return {
      phase: task
        ? `Aguardando tarefa em segundo plano: ${task}`
        : 'Aguardando tarefa em segundo plano',
      detail: 'Nenhuma ação sua é necessária; os limites de tempo continuam ativos.',
      toolName: task || 'background',
      lastEventAt: new Date().toISOString(),
      eventCount: 0,
    };
  }

  return {
    phase: task
      ? `Aguardando você: ${task}`
      : 'Aguardando ação do usuário (login / background)',
    detail:
      'A mesa tenta abrir o navegador automaticamente. Conclua o login e o agente segue.',
    toolName: task || 'background',
    lastEventAt: new Date().toISOString(),
    eventCount: 0,
  };
}

export function mapAgyProgressLine(
  stream: 'stdout' | 'stderr',
  line: string,
  previous: AgentProgress | null,
): AgentProgress | null {
  const idle = mapAgyIdleBackgroundLine(line);
  const carry = (
    progress: AgentProgress,
    update?: { snapshot?: string | null; delta?: string | null },
  ) => withAssistantText(progress, previous, update);

  if (idle) {
    return carry({
      ...idle,
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  if (stream !== 'stdout' || !line.startsWith('{')) return null;
  const parsed = tryParseJson(line);
  if (!parsed || typeof parsed !== 'object') return null;
  const event = parsed as AgyStreamEvent;

  if (event.event === 'step_update' && event.step_update) {
    const step = event.step_update;
    const toolName = step.tool_name || step.tool_info?.name || null;
    const command = commandFromToolInfo(step.tool_info);
    if (step.step_type === 'tool' && step.state === 'ACTIVE') {
      return carry({
        phase: toolName
          ? `Antigravity: ${toolName}`
          : 'Antigravity: ferramenta…',
        detail: command,
        toolName,
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    if (step.step_type === 'tool' && step.state === 'DONE') {
      return carry({
        phase: toolName
          ? `Antigravity: ${toolName} ok`
          : 'Antigravity: ferramenta ok',
        detail: command,
        toolName,
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    if (step.step_type === 'agent_response' && step.state === 'ACTIVE') {
      const delta = step.text_delta ?? '';
      return carry(
        {
          phase: 'Antigravity respondendo…',
          detail: delta
            ? delta.trim().slice(0, 200)
            : (previous?.detail ?? null),
          toolName: previous?.toolName ?? null,
          lastEventAt: new Date().toISOString(),
          eventCount: (previous?.eventCount ?? 0) + 1,
        },
        delta ? { delta } : undefined,
      );
    }
  }

  if (event.event === 'result' && event.result) {
    const status = event.result.status || 'done';
    const response =
      typeof event.result.response === 'string'
        ? event.result.response.trim()
        : '';
    return carry(
      {
        phase:
          status === 'SUCCESS'
            ? 'Antigravity concluiu'
            : `Antigravity: ${status}`,
        detail: event.result.error?.slice(0, 240) || null,
        toolName: 'antigravity',
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      },
      response ? { snapshot: response } : undefined,
    );
  }

  return null;
}
