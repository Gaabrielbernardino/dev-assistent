import type { AgentBackendId } from './backend.js';

/**
 * Backends cujo CLI já carrega regras/skills/MCP do disco (cwd / home).
 * Nesses casos a mesa não reinjeta AGENTS.md/CLAUDE.md nem catálogo on-demand.
 * Cursor SDK continua com inject explícito (não tem o mesmo auto-discovery do CLI).
 */
const NATIVE_PROJECT_CONTEXT_BACKENDS = new Set<AgentBackendId>([
  'claude-code',
  'codex',
  'antigravity',
]);

export function trustsNativeProjectContext(
  backendId: AgentBackendId | string | null | undefined,
): boolean {
  if (!backendId) return false;
  return NATIVE_PROJECT_CONTEXT_BACKENDS.has(backendId as AgentBackendId);
}
