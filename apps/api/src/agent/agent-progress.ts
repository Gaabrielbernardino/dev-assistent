import {
  appendAssistantDelta,
  mergeAssistantText,
} from './assistant-text.js';
import type { RunUsageSnapshot } from './run-usage.js';

export type AgentProgress = {
  phase: string;
  detail: string | null;
  toolName: string | null;
  lastEventAt: string;
  eventCount: number;
  runUsage?: RunUsageSnapshot | null;
  /**
   * Texto parcial da resposta do assistente (stream).
   * Acumulado entre eventos; a UI do Chat renderiza ao vivo.
   */
  assistantText?: string | null;
};

/** Preserva/atualiza `assistantText` ao montar um novo snapshot de progresso. */
export function withAssistantText(
  progress: AgentProgress,
  previous: AgentProgress | null,
  update?: { snapshot?: string | null; delta?: string | null },
): AgentProgress {
  let text = previous?.assistantText ?? progress.assistantText ?? null;
  if (update?.delta) {
    text = appendAssistantDelta(text, update.delta);
  } else if (update?.snapshot != null && update.snapshot !== '') {
    text = mergeAssistantText(text, update.snapshot);
  }
  return { ...progress, assistantText: text };
}

const TOOL_LABELS: Record<string, string> = {
  read_file: 'lendo arquivo',
  read: 'lendo arquivo',
  Read: 'lendo arquivo',
  write: 'escrevendo arquivo',
  Write: 'escrevendo arquivo',
  edit: 'editando arquivo',
  Edit: 'editando arquivo',
  search_replace: 'editando arquivo',
  StrReplace: 'editando arquivo',
  run_terminal_cmd: 'rodando comando',
  shell: 'rodando comando',
  Bash: 'rodando comando',
  PowerShell: 'rodando PowerShell',
  grep: 'buscando no código',
  Grep: 'buscando no código',
  glob_file_search: 'listando arquivos',
  glob: 'listando arquivos',
  Glob: 'listando arquivos',
  codebase_search: 'pesquisando o projeto',
  list_dir: 'listando pasta',
  ls: 'listando pasta',
  delete_file: 'removendo arquivo',
  edit_notebook: 'editando notebook',
  NotebookEdit: 'editando notebook',
  web_search: 'pesquisando na web',
  WebSearch: 'pesquisando na web',
  Task: 'delegando subtarefa',
  Skill: 'usando skill',
};

function friendlyTool(name: string): string {
  const key = name.trim();
  return TOOL_LABELS[key] ?? TOOL_LABELS[key.toLowerCase()] ?? key;
}

type StreamLike = {
  type?: string;
  status?: string;
  name?: string;
  text?: string;
  message?: { content?: Array<{ type?: string; text?: string }> };
};

/**
 * Traduz um evento de stream (formato legado SDK) em progresso legível.
 * CLIs usam mapProgressLine em cli-process; esta função fica para testes/legado.
 * Retorna null para eventos que não devem atualizar o painel.
 */
export function progressFromStreamEvent(
  event: StreamLike,
  previous: AgentProgress | null,
): AgentProgress | null {
  const now = new Date().toISOString();
  const eventCount = (previous?.eventCount ?? 0) + 1;
  const base = {
    detail: null as string | null,
    toolName: null as string | null,
    lastEventAt: now,
    eventCount,
  };

  const carry = (progress: AgentProgress, update?: { snapshot?: string | null }) =>
    withAssistantText(progress, previous, update);

  switch (event.type) {
    case 'status': {
      const status = String(event.status ?? '').toUpperCase();
      const map: Record<string, string> = {
        CREATING: 'Preparando o ambiente do agente…',
        RUNNING: 'Agente em execução…',
        FINISHED: 'Finalizando…',
        ERROR: 'O agente reportou erro…',
        CANCELLED: 'Cancelando…',
        EXPIRED: 'A execução expirou…',
      };
      return carry({
        ...base,
        phase: map[status] ?? `Status: ${status || 'desconhecido'}`,
      });
    }
    case 'task': {
      const text = event.text?.trim();
      if (!text) return null;
      return carry({ ...base, phase: text, detail: text });
    }
    case 'tool_call': {
      const tool = String(event.name ?? 'ferramenta');
      const label = friendlyTool(tool);
      const status = String(event.status ?? '');
      if (status === 'running') {
        return carry({
          ...base,
          phase: `Em andamento: ${label}`,
          detail: label,
          toolName: tool,
        });
      }
      if (status === 'completed') {
        return carry({
          ...base,
          phase: `Concluiu: ${label}`,
          detail: label,
          toolName: tool,
        });
      }
      if (status === 'error') {
        return carry({
          ...base,
          phase: `Falha em: ${label}`,
          detail: label,
          toolName: tool,
        });
      }
      return carry({
        ...base,
        phase: `Ferramenta: ${label}`,
        detail: label,
        toolName: tool,
      });
    }
    case 'thinking':
      return carry({ ...base, phase: 'Raciocinando sobre a solicitação…' });
    case 'assistant': {
      const text = (event.message?.content ?? [])
        .map((block) =>
          block.type === 'text' && typeof block.text === 'string'
            ? block.text
            : '',
        )
        .join('')
        .trim();
      if (!text && !event.text?.trim()) return null;
      return carry(
        { ...base, phase: 'Escrevendo resposta…' },
        { snapshot: text || event.text },
      );
    }
    default:
      return null;
  }
}
