import type { AgentProgress } from './agent-progress.js';
import type { AgentFollowUp } from './follow-ups.js';
import type { RunUsageSnapshot } from './run-usage.js';

/** Providers conhecidos. Novos SDKs entram aqui + em `backends/`. */
export type AgentBackendId =
  | 'cursor'
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'ollama';

export const AGENT_BACKEND_IDS: AgentBackendId[] = [
  'cursor',
  'antigravity',
  'claude-code',
  'codex',
  'ollama',
];

export type AgentModelSelection = {
  id: string;
  params?: { id: string; value: string }[];
};

export type AgentRunAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path: string;
};

export type AgentRunInput = {
  utterance: string;
  intent: string | null;
  projectName: string;
  localPath: string;
  /** Sessão nativa do provider (quando resume existir). */
  agentId?: string | null;
  /**
   * Resumo acumulado da work session (decisões + estado do fio).
   * Camada separada do system prompt.
   */
  sessionContextSummary?: string | null;
  /**
   * Regras/docs do repo (AGENTS.md, PROJETO.md, …) — política estável.
   * Separada de skills/MCP.
   */
  projectPolicy?: string | null;
  /**
   * Skills só quando a solicitação/contexto pedir (senão null).
   */
  skillsBlock?: string | null;
  /**
   * Catálogo MCP só quando a solicitação/contexto pedir (senão null; sem secrets).
   */
  mcpsBlock?: string | null;
  /**
   * Blocos extras (ex.: failover de cota). Não é histórico de sessão.
   */
  priorSummaries?: string[];
  modelSelection?: AgentModelSelection | null;
  /** Arquivos/imagens anexados à solicitação. */
  attachments?: AgentRunAttachment[];
  /** Mensagem de commit confirmada na mesa, quando a solicitação pede commit. */
  commitMessage?: string | null;
  /**
   * Execução somente leitura (sub-agents). Só honrada por backends com
   * `enforcesReadOnly`; os demais nunca devem receber `readOnly: true`.
   */
  readOnly?: boolean;
  onProgress?: (progress: AgentProgress) => void | Promise<void>;
};

export type AgentRunResult = {
  ok: boolean;
  cancelled?: boolean;
  stalled?: boolean;
  summary: string;
  followUps?: AgentFollowUp[];
  runId?: string;
  agentId?: string | null;
  runUsage?: RunUsageSnapshot | null;
};

export type AgentBackendInfo = {
  id: AgentBackendId;
  label: string;
  /** Se false, listModels pode ser vazio / local. */
  supportsModels: boolean;
};

export interface AgentBackend {
  readonly id: AgentBackendId;
  readonly label: string;
  readonly supportsModels: boolean;
  /** O CLI impõe somente leitura (sandbox/permissões) quando `input.readOnly`. */
  readonly enforcesReadOnly?: boolean;
  run(orderId: string, input: AgentRunInput): Promise<AgentRunResult>;
  cancel(orderId: string): Promise<boolean>;
}

export function isAgentBackendId(value: string): value is AgentBackendId {
  return (AGENT_BACKEND_IDS as string[]).includes(value);
}
