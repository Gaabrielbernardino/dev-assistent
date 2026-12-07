import type { AgentBackend, AgentRunInput } from '../backend.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

/** Headless mesa: skip prompts unless explicitly disabled with =0. */
function skipPermissionsEnabled(): boolean {
  const raw =
    process.env.ANTIGRAVITY_SKIP_PERMISSIONS?.trim() ||
    process.env.AGENT_CLI_SKIP_PERMISSIONS?.trim();
  if (raw === undefined || raw === '') return true;
  return raw !== '0' && raw.toLowerCase() !== 'false';
}

async function config(): Promise<CliBackendConfig> {
  // `auto` exige conta com esse modo; na prática o CLI avisa e cai no default
  // — e sem skip de permissões fica travado esperando TTY.
  const mode =
    process.env.ANTIGRAVITY_MODE?.trim() || 'accept-edits';
  const resolved =
    (await resolveBackendExecutable('antigravity')) ||
    resolveBin(['ANTIGRAVITY_BIN', 'AGY_BIN'], 'agy');

  return {
    id: 'antigravity',
    label: 'Antigravity',
    buildCommand(prompt, _input: AgentRunInput) {
      const args = [
        '-p',
        prompt,
        '--mode',
        mode,
        '--output-format',
        process.env.ANTIGRAVITY_OUTPUT_FORMAT?.trim() || 'text',
      ];
      if (skipPermissionsEnabled()) {
        args.push('--dangerously-skip-permissions');
      }
      return {
        command: resolved,
        args,
      };
    },
  };
}

export const antigravityBackend: AgentBackend = {
  id: 'antigravity',
  label: 'Antigravity',
  supportsModels: false,

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
