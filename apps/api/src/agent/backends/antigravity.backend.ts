import type { AgentBackend, AgentRunInput } from '../backend.js';
import {
  cliModelFlagsForCatalog,
  listProviderModels,
} from '../provider-models.js';
import {
  extractAgySummary,
  extractAgyUsage,
  mapAgyProgressLine,
} from './agy-result.js';
import { cliSkipPermissionsEnabled } from './cli-permissions.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

/** Headless mesa: skip prompts unless explicitly disabled with =0. */
function skipPermissionsEnabled(): boolean {
  const raw = process.env.ANTIGRAVITY_SKIP_PERMISSIONS?.trim();
  if (raw !== undefined && raw !== '') {
    return raw !== '0' && raw.toLowerCase() !== 'false';
  }
  return cliSkipPermissionsEnabled();
}

/**
 * Sem timeout o agy pode ficar eternamente em
 * "root agent idle; waiting for N background task(s)" (OAuth, etc.).
 * 5m matava turns longos (implementação com dezenas de arquivos).
 * Default alinhado ao CLI_MAX_RUN_MS (45m); `0`/`off` desliga.
 */
function printTimeout(): string {
  const raw = process.env.ANTIGRAVITY_PRINT_TIMEOUT?.trim();
  if (raw === '0' || raw?.toLowerCase() === 'off') return '0';
  if (raw) return raw;
  return '45m';
}

async function config(): Promise<CliBackendConfig> {
  // `auto` exige conta com esse modo; na prática o CLI avisa e cai no default
  // — e sem skip de permissões fica travado esperando TTY.
  const mode =
    process.env.ANTIGRAVITY_MODE?.trim() || 'accept-edits';
  // stream-json: progresso por ferramenta; json ainda suportado via extract.
  const outputFormat =
    process.env.ANTIGRAVITY_OUTPUT_FORMAT?.trim() || 'stream-json';
  const resolved =
    (await resolveBackendExecutable('antigravity')) ||
    resolveBin(['ANTIGRAVITY_BIN', 'AGY_BIN'], 'agy');
  const timeout = printTimeout();
  const { models } = await listProviderModels('antigravity');

  return {
    id: 'antigravity',
    label: 'Antigravity',
    extractSummary: extractAgySummary,
    extractUsage: extractAgyUsage,
    mapProgressLine: mapAgyProgressLine,
    buildCommand(bundle, input: AgentRunInput) {
      // Só manda --effort se o catálogo do agy declarar o param no modelo.
      const { model, effort } = cliModelFlagsForCatalog(
        input.modelSelection,
        models,
      );
      const args = [
        '-p',
        bundle.prompt,
        '--mode',
        mode,
        '--output-format',
        outputFormat,
      ];
      if (timeout && timeout !== '0') {
        args.push('--print-timeout', timeout);
      }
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
