import type { AgentBackend, AgentRunInput } from '../backend.js';
import { cliModelFlags } from '../provider-models.js';
import { cliSkipPermissionsEnabled } from './cli-permissions.js';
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
  const resolved =
    (await resolveBackendExecutable('claude-code')) ||
    resolveBin(['CLAUDE_CODE_BIN', 'CLAUDE_BIN'], 'claude');

  return {
    id: 'claude-code',
    label: 'Claude Code',
    buildCommand(prompt, input: AgentRunInput) {
      const { model, effort } = cliModelFlags(input.modelSelection);
      const args = [
        '-p',
        prompt,
        '--permission-mode',
        permissionMode,
        '--output-format',
        process.env.CLAUDE_CODE_OUTPUT_FORMAT?.trim() || 'text',
      ];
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

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
