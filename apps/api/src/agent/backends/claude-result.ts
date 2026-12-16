import {
  type AgentProgress,
  withAssistantText,
} from '../agent-progress.js';
import type { RunTokenUsage } from '../run-usage.js';

type ClaudeContentBlock = {
  type?: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  thinking?: string;
  tool_use_id?: string;
  content?: string | ClaudeContentBlock[];
};

type ClaudeStreamEvent = {
  type?: string;
  subtype?: string;
  result?: string;
  is_error?: boolean;
  message?: {
    content?: ClaudeContentBlock[];
  };
  tool_use_result?: {
    type?: string;
    file?: { filePath?: string };
  };
};

const TOOL_PHASE: Record<string, string> = {
  Read: 'Lendo',
  Write: 'Escrevendo',
  Edit: 'Editando',
  NotebookEdit: 'Editando notebook',
  Bash: 'Rodando comando',
  PowerShell: 'Rodando PowerShell',
  Glob: 'Buscando arquivos',
  Grep: 'Buscando no código',
  WebSearch: 'Pesquisando na web',
  Task: 'Delegando subtarefa',
  Skill: 'Usando skill',
  ToolSearch: 'Buscando ferramenta',
};

const FILE_CREATED_RE =
  /File (?:created|updated|written) successfully at:\s*(.+?)(?:\s+\(|$)/i;
const PATH_IN_TEXT_RE =
  /(?:[A-Za-z]:)?(?:[\\/][\w.@~ +-]+)+\.\w{1,8}/;

function tryParseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function shortClaudePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').trim();
  if (!normalized) return filePath;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 3) return parts.join('/');
  return parts.slice(-3).join('/');
}

function pathFromInput(input: Record<string, unknown> | undefined): string | null {
  if (!input) return null;
  const candidates = [
    input.file_path,
    input.filePath,
    input.path,
    input.notebook_path,
  ];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      return shortClaudePath(value.trim());
    }
  }
  if (typeof input.command === 'string' && input.command.trim()) {
    return input.command.trim().slice(0, 160);
  }
  if (typeof input.pattern === 'string' && input.pattern.trim()) {
    return input.pattern.trim().slice(0, 120);
  }
  if (typeof input.query === 'string' && input.query.trim()) {
    return input.query.trim().slice(0, 120);
  }
  return null;
}

function pathFromToolResultText(text: string): string | null {
  const created = FILE_CREATED_RE.exec(text);
  if (created?.[1]) return shortClaudePath(created[1].trim());
  const embedded = PATH_IN_TEXT_RE.exec(text);
  if (embedded?.[0]) return shortClaudePath(embedded[0].trim());
  return null;
}

function toolResultText(event: ClaudeStreamEvent): string {
  const blocks = event.message?.content ?? [];
  for (const block of blocks) {
    if (block.type === 'tool_result') {
      if (typeof block.content === 'string') return block.content;
      if (Array.isArray(block.content)) {
        return block.content
          .map((item) => (typeof item.text === 'string' ? item.text : ''))
          .join('\n');
      }
    }
  }
  return '';
}

function mapToolUse(
  block: ClaudeContentBlock,
  previous: AgentProgress | null,
): AgentProgress | null {
  const name = block.name?.trim();
  if (!name) return null;
  const verb = TOOL_PHASE[name] ?? `Usando ${name}`;
  const detail = pathFromInput(block.input) ?? previous?.detail ?? null;
  return {
    phase: detail ? `${verb} ${detail}` : `${verb}…`,
    detail,
    toolName: name,
    lastEventAt: new Date().toISOString(),
    eventCount: (previous?.eventCount ?? 0) + 1,
  };
}

function keepToolName(previous: AgentProgress | null): string {
  const tool = previous?.toolName?.trim();
  if (tool && tool !== 'claude-code') return tool;
  return 'claude-code';
}

/**
 * Traduz uma linha NDJSON do Claude Code (`--output-format stream-json --verbose`)
 * em progresso legível para a mesa (ferramenta + arquivo).
 */
export function mapClaudeProgressLine(
  stream: 'stdout' | 'stderr',
  line: string,
  previous: AgentProgress | null,
): AgentProgress | null {
  if (stream !== 'stdout' || !line.startsWith('{')) return null;
  const parsed = tryParseJson(line);
  if (!parsed || typeof parsed !== 'object') return null;
  const event = parsed as ClaudeStreamEvent;
  const type = event.type?.trim();

  const carry = (
    progress: AgentProgress,
    update?: { snapshot?: string | null },
  ) => withAssistantText(progress, previous, update);

  if (type === 'system') {
    if (event.subtype === 'init') {
      return carry({
        phase: 'Claude Code iniciado',
        detail: previous?.detail ?? null,
        toolName: 'claude-code',
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    // hooks / outros system events: mantém vivo sem poluir
    return carry({
      phase: previous?.phase?.startsWith('Claude')
        ? previous.phase
        : 'Claude Code em execução…',
      detail: previous?.detail ?? null,
      toolName: keepToolName(previous),
      lastEventAt: new Date().toISOString(),
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  if (type === 'assistant') {
    const blocks = event.message?.content ?? [];
    for (const block of blocks) {
      if (block.type === 'tool_use') {
        const toolProgress = mapToolUse(block, previous);
        if (!toolProgress) return null;
        return withAssistantText(toolProgress, previous);
      }
    }
    if (blocks.some((block) => block.type === 'thinking')) {
      return carry({
        phase: 'Claude está pensando…',
        detail: previous?.detail ?? null,
        toolName: keepToolName(previous),
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    const text = blocks
      .map((block) =>
        block.type === 'text' && typeof block.text === 'string'
          ? block.text
          : '',
      )
      .join('')
      .trim();
    if (text) {
      return carry(
        {
          phase: 'Claude está respondendo…',
          detail: previous?.detail ?? null,
          toolName: keepToolName(previous),
          lastEventAt: new Date().toISOString(),
          eventCount: (previous?.eventCount ?? 0) + 1,
        },
        { snapshot: text },
      );
    }
    return carry({
      phase: 'Claude está processando…',
      detail: previous?.detail ?? null,
      toolName: keepToolName(previous),
      lastEventAt: new Date().toISOString(),
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  if (type === 'user') {
    const filePath =
      event.tool_use_result?.file?.filePath ||
      pathFromToolResultText(toolResultText(event));
    const previousTool = keepToolName(previous);
    if (filePath) {
      const short = shortClaudePath(filePath);
      const wrote =
        previousTool === 'Write' ||
        previousTool === 'Edit' ||
        /File (?:created|updated|written) successfully/i.test(
          toolResultText(event),
        );
      return carry({
        phase: wrote ? `Alterou ${short}` : `Leu ${short}`,
        detail: short,
        toolName: wrote
          ? previousTool === 'claude-code'
            ? 'Write'
            : previousTool
          : previousTool === 'claude-code'
            ? 'Read'
            : previousTool,
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    if (previousTool !== 'claude-code') {
      const verb = TOOL_PHASE[previousTool] ?? previousTool;
      return carry({
        phase: previous?.detail
          ? `${verb} ok · ${previous.detail}`
          : `${verb} ok`,
        detail: previous?.detail ?? null,
        toolName: previousTool,
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      });
    }
    return carry({
      phase: 'Claude recebeu resultado da ferramenta…',
      detail: previous?.detail ?? null,
      toolName: previousTool,
      lastEventAt: new Date().toISOString(),
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  if (type === 'rate_limit_event') {
    return carry({
      phase: previous?.phase ?? 'Claude Code em execução…',
      detail: previous?.detail ?? null,
      toolName: keepToolName(previous),
      lastEventAt: new Date().toISOString(),
      eventCount: (previous?.eventCount ?? 0) + 1,
    });
  }

  if (type === 'result') {
    const resultText =
      typeof event.result === 'string' ? event.result.trim() : '';
    return carry(
      {
        phase: event.is_error
          ? 'Claude Code terminou com erro'
          : 'Claude Code concluiu',
        detail: resultText
          ? resultText.slice(0, 240)
          : (previous?.detail ?? null),
        toolName: 'claude-code',
        lastEventAt: new Date().toISOString(),
        eventCount: (previous?.eventCount ?? 0) + 1,
      },
      resultText ? { snapshot: resultText } : undefined,
    );
  }

  // Qualquer outro JSON do stream: marca atividade sem jogar bruto na UI.
  return carry({
    phase: previous?.phase ?? 'Claude Code em execução…',
    detail: previous?.detail ?? null,
    toolName: keepToolName(previous),
    lastEventAt: new Date().toISOString(),
    eventCount: (previous?.eventCount ?? 0) + 1,
  });
}

/** Extrai o texto final do evento `result` no stream-json. */
export function extractClaudeSummary(
  stdout: string,
  stderr: string,
): string | null {
  const lines = stdout.split(/\r?\n/).reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    const parsed = tryParseJson(trimmed) as ClaudeStreamEvent | null;
    if (!parsed || parsed.type !== 'result') continue;
    if (typeof parsed.result === 'string' && parsed.result.trim()) {
      return parsed.result.trim();
    }
  }
  const err = stderr.trim();
  return err ? err.slice(-2000) : null;
}

export function extractClaudeUsage(
  stdout: string,
  _stderr: string,
): RunTokenUsage | null {
  const lines = stdout.split(/\r?\n/).reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') || !trimmed.includes('"usage"')) continue;
    const parsed = tryParseJson(trimmed) as {
      type?: string;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
      };
    } | null;
    if (!parsed || parsed.type !== 'result' || !parsed.usage) continue;
    const inputTokens = parsed.usage.input_tokens ?? 0;
    const outputTokens = parsed.usage.output_tokens ?? 0;
    const cacheReadTokens = parsed.usage.cache_read_input_tokens ?? 0;
    const cacheWriteTokens = parsed.usage.cache_creation_input_tokens ?? 0;
    const totalTokens =
      inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
    if (totalTokens <= 0) continue;
    return {
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      totalTokens,
    };
  }
  return null;
}
