import type { AgentBackend, AgentRunInput } from '../backend.js';
import { cliModelFlags } from '../provider-models.js';
import { cliSkipPermissionsEnabled } from './cli-permissions.js';
import {
  extractCursorSummary,
  extractCursorUsage,
  mapCursorProgressLine,
} from './cursor-result.js';
import { envWithoutCursorApiKey } from './cli-auth.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

/**
 * Cursor Agent CLI (`agent`) — mesmo padrão de Claude/Codex/agy.
 * Docs: https://cursor.com/docs/cli
 *
 * Headless típico:
 *   agent -p "…" --output-format stream-json --force [--model id]
 */
async function config(): Promise<CliBackendConfig> {
  const outputFormat =
    process.env.CURSOR_AGENT_OUTPUT_FORMAT?.trim() || 'stream-json';
  const force =
    process.env.CURSOR_AGENT_FORCE?.trim() === '0'
      ? false
      : cliSkipPermissionsEnabled() ||
        process.env.CURSOR_AGENT_FORCE?.trim() === '1';
  const resolved =
    (await resolveBackendExecutable('cursor')) ||
    resolveBin(['CURSOR_AGENT_BIN', 'AGENT_BIN'], 'agent');

  const stallRaw = process.env.CURSOR_STALL_ABORT_MS?.trim();
  const stallAbortMs =
    stallRaw === '0' || stallRaw?.toLowerCase() === 'off'
      ? 0
      : Number.isFinite(Number(stallRaw)) && Number(stallRaw) >= 30_000
        ? Math.floor(Number(stallRaw))
        : 3 * 60_000;

  return {
    id: 'cursor',
    label: 'Cursor',
    mapProgressLine: mapCursorProgressLine,
    extractSummary: extractCursorSummary,
    extractUsage: extractCursorUsage,
    stallAbortMs,
    buildCommand(bundle, input: AgentRunInput) {
      const { model } = cliModelFlags(input.modelSelection);
      const args = ['-p', bundle.prompt, '--output-format', outputFormat];
      if (force) {
        args.push('--force');
      }
      if (model) {
        args.push('--model', model);
      }
      return {
        command: resolved,
        args,
        // Evita que CURSOR_API_KEY do .env da API derrube o login OAuth do CLI.
        env: envWithoutCursorApiKey(),
      };
    },
  };
}

export const cursorBackend: AgentBackend = {
  id: 'cursor',
  label: 'Cursor',
  supportsModels: true,

  async run(orderId, input) {
    return runCliBackend(orderId, input, await config());
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
