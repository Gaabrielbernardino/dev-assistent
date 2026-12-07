import type { AgentBackend, AgentRunInput } from '../backend.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

async function config(): Promise<CliBackendConfig> {
  const sandbox =
    process.env.CODEX_SANDBOX?.trim() ||
    (process.env.AGENT_CLI_SKIP_PERMISSIONS === '1'
      ? 'danger-full-access'
      : 'workspace-write');
  const resolved =
    (await resolveBackendExecutable('codex')) ||
    resolveBin(['CODEX_BIN'], 'codex');

  return {
    id: 'codex',
    label: 'Codex',
    buildCommand(prompt, input: AgentRunInput) {
      const args = ['exec', '--sandbox', sandbox, '--json'];
      if (process.env.CODEX_TRUST === '1') args.push('--trust');
      if (input.modelSelection?.id && input.modelSelection.id !== 'auto') {
        args.push('--model', input.modelSelection.id);
      }
      args.push(prompt);
      return {
        command: resolved,
        args,
      };
    },
    mapProgressLine(stream, line, previous) {
      if (stream !== 'stdout') return null;
      try {
        const event = JSON.parse(line) as {
          type?: string;
          item?: { type?: string; text?: string; command?: string };
        };
        const type = event.type ?? '';
        if (type === 'item.started' || type === 'item.updated') {
          const itemType = event.item?.type ?? 'item';
          const detail =
            event.item?.command?.trim() ||
            event.item?.text?.trim()?.slice(0, 200) ||
            null;
          return {
            phase: `Codex: ${itemType}`,
            detail,
            toolName: itemType,
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          };
        }
        if (type === 'turn.started') {
          return {
            phase: 'Codex: turno iniciado…',
            detail: null,
            toolName: null,
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          };
        }
      } catch {
        // não é JSON
      }
      return null;
    },
    extractSummary(stdout) {
      const messages: string[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const event = JSON.parse(trimmed) as {
            item?: { type?: string; text?: string };
          };
          if (
            event.item?.type === 'agent_message' &&
            event.item.text?.trim()
          ) {
            messages.push(event.item.text.trim());
          }
        } catch {
          // skip
        }
      }
      if (messages.length > 0) return messages.join('\n\n');
      return null;
    },
  };
}

export const codexBackend: AgentBackend = {
  id: 'codex',
  label: 'Codex',
  supportsModels: false,

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
