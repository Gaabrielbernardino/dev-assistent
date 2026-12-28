import {
  isAgentBackendId,
  type AgentBackend,
  type AgentBackendId,
  type AgentBackendInfo,
} from '../backend.js';
import { antigravityBackend } from './antigravity.backend.js';
import { claudeCodeBackend } from './claude-code.backend.js';
import { codexBackend } from './codex.backend.js';
import { cursorBackend } from './cursor.backend.js';
import { ollamaBackend } from './ollama.backend.js';

const backends: Record<AgentBackendId, AgentBackend> = {
  cursor: cursorBackend,
  antigravity: antigravityBackend,
  'claude-code': claudeCodeBackend,
  codex: codexBackend,
  ollama: ollamaBackend,
};

export function listAgentBackends(): AgentBackendInfo[] {
  return Object.values(backends).map((backend) => ({
    id: backend.id,
    label: backend.label,
    supportsModels: backend.supportsModels,
  }));
}

export function resolveAgentBackendId(
  preferred?: string | null,
): AgentBackendId {
  const fromArg = preferred?.trim().toLowerCase();
  // Stub demo removido — solicitações/sessões antigas caem no Cursor.
  if (fromArg === 'stub') return 'cursor';
  if (fromArg && isAgentBackendId(fromArg)) return fromArg;

  const fromEnv = process.env.AGENT_PROVIDER?.trim().toLowerCase();
  if (fromEnv === 'stub') return 'cursor';
  if (fromEnv && isAgentBackendId(fromEnv)) return fromEnv;

  return 'cursor';
}

/** Backends que impõem somente leitura (elegíveis a sub-agents). */
export function listReadOnlyBackendIds(): AgentBackendId[] {
  return Object.values(backends)
    .filter((backend) => backend.enforcesReadOnly === true)
    .map((backend) => backend.id);
}

export function getAgentBackend(preferred?: string | null): AgentBackend {
  const id = resolveAgentBackendId(preferred);
  return backends[id];
}
