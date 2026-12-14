import type { AgentBackendId } from './backend.js';

/**
 * Backends cujo CLI já carrega regras/skills/MCP do disco (cwd / home).
 * Nesses casos a mesa não reinjeta AGENTS.md/CLAUDE.md nem catálogo on-demand.
 */
const NATIVE_PROJECT_CONTEXT_BACKENDS = new Set<AgentBackendId>([
  'claude-code',
  'codex',
  'antigravity',
  'cursor',
]);

export function trustsNativeProjectContext(
  backendId: AgentBackendId | string | null | undefined,
): boolean {
  if (!backendId) return false;
  return NATIVE_PROJECT_CONTEXT_BACKENDS.has(backendId as AgentBackendId);
}
