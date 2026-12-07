import type { AgentBackend, AgentRunInput } from '../backend.js';
import { cliModelFlags } from '../provider-models.js';
import { extractAgySummary, extractAgyUsage } from './agy-result.js';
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
  // json traz response + usage (tokens); text não expõe usage.
  const outputFormat =
    process.env.ANTIGRAVITY_OUTPUT_FORMAT?.trim() || 'json';
  const resolved =
    (await resolveBackendExecutable('antigravity')) ||
    resolveBin(['ANTIGRAVITY_BIN', 'AGY_BIN'], 'agy');

  return {
    id: 'antigravity',
    label: 'Antigravity',
    extractSummary: extractAgySummary,
    extractUsage: extractAgyUsage,
    buildCommand(prompt, input: AgentRunInput) {
      const { model, effort } = cliModelFlags(input.modelSelection);
      const args = [
        '-p',
        prompt,
        '--mode',
        mode,
        '--output-format',
        outputFormat,
      ];
      if (model) {
        args.push('--model', model);
      }
      if (effort) {
        args.push('--effort', effort);
      }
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
  supportsModels: true,

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
