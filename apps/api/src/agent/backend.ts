import type { AgentProgress } from './agent-progress.js';
import type { AgentFollowUp } from './follow-ups.js';
import type { RunUsageSnapshot } from './run-usage.js';

/** Providers conhecidos. Novos SDKs entram aqui + em `backends/`. */
export type AgentBackendId =
  | 'cursor'
  | 'antigravity'
  | 'claude-code'
  | 'codex';

export const AGENT_BACKEND_IDS: AgentBackendId[] = [
  'cursor',
  'antigravity',
  'claude-code',
  'codex',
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
  priorSummaries?: string[];
  modelSelection?: AgentModelSelection | null;
  /** Arquivos/imagens anexados ao pedido. */
  attachments?: AgentRunAttachment[];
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
  run(orderId: string, input: AgentRunInput): Promise<AgentRunResult>;
  cancel(orderId: string): Promise<boolean>;
}

export function isAgentBackendId(value: string): value is AgentBackendId {
  return (AGENT_BACKEND_IDS as string[]).includes(value);
}
