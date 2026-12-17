import type { AgentBackend, AgentRunInput } from '../backend.js';
import { cliModelFlags } from '../provider-models.js';
import {
  extractClaudeSummary,
  extractClaudeUsage,
  mapClaudeProgressLine,
} from './claude-result.js';
import {
  claudePermissionArgs,
  cliSkipPermissionsEnabled,
} from './cli-permissions.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

async function config(): Promise<CliBackendConfig> {
  // Padrão headless = bypass (igual agy/docs). acceptEdits pede Bash e trava sem TTY.
  const permissionMode =
    process.env.CLAUDE_CODE_PERMISSION_MODE?.trim() ||
    (cliSkipPermissionsEnabled() ? 'bypassPermissions' : 'acceptEdits');
  // stream-json + verbose: progresso por ferramenta/arquivo na mesa.
  // `text` deixa a mesa sem sinais e o watchdog corta aos 180s.
  const outputFormat =
    process.env.CLAUDE_CODE_OUTPUT_FORMAT?.trim() || 'stream-json';
  const resolved =
    (await resolveBackendExecutable('claude-code')) ||
    resolveBin(['CLAUDE_CODE_BIN', 'CLAUDE_BIN'], 'claude');

  // Opus High/Max pode ficar minutos em thinking sem stdout entre tools.
  const stallRaw = process.env.CLAUDE_CODE_STALL_ABORT_MS?.trim();
  const stallAbortMs =
    stallRaw === '0' || stallRaw?.toLowerCase() === 'off'
      ? 0
      : Number.isFinite(Number(stallRaw)) && Number(stallRaw) >= 30_000
        ? Math.floor(Number(stallRaw))
        // 10 min: Opus pode pensar vários minutos; além disso Bash preso
        // (curl/sleep loop) deve cair no stall — keepalives não renovam mais.
        : 10 * 60_000;

  return {
    id: 'claude-code',
    label: 'Claude Code',
    supportsAppendSystemPrompt: true,
    mapProgressLine: mapClaudeProgressLine,
    extractSummary: extractClaudeSummary,
    extractUsage: extractClaudeUsage,
    stallAbortMs,
    buildCommand(bundle, input: AgentRunInput) {
      const { model, effort } = cliModelFlags(input.modelSelection);
      const args = [
        '-p',
        bundle.prompt,
        ...claudePermissionArgs(input.readOnly, permissionMode),
        '--output-format',
        outputFormat,
      ];
      // Append = harness da mesa; não usa --system-prompt (substitui o nativo).
      const append = bundle.appendSystemPrompt?.trim();
      if (append) {
        args.push('--append-system-prompt', append);
      }
      if (outputFormat === 'stream-json') {
        args.push('--verbose');
      }
      if (model) {
        args.push('--model', model);
      }
      if (effort) {
        args.push('--effort', effort);
      }
      return {
        command: resolved,
        args,
      };
    },
  };
}

export const claudeCodeBackend: AgentBackend = {
  id: 'claude-code',
  label: 'Claude Code',
  supportsModels: true,
  enforcesReadOnly: true,

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
