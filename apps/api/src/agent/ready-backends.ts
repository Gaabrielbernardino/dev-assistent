import type { AgentBackendId } from './backend.js';
import { listAgentBackendStatuses } from './backends/cli-status.js';

/** Agentes instalados e autenticados neste momento. */
export async function listReadyBackendIds(): Promise<AgentBackendId[]> {
  const { backends } = await listAgentBackendStatuses();
  return backends.filter((item) => item.ready).map((item) => item.id);
}
