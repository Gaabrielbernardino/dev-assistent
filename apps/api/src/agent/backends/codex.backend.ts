import type { AgentBackend, AgentRunInput, AgentRunResult } from '../backend.js';
import {
  type AgentProgress,
  withAssistantText,
} from '../agent-progress.js';
import { cliModelFlags } from '../provider-models.js';
import {
  cliSkipPermissionsEnabled,
  codexSandboxMode,
} from './cli-permissions.js';
import { resolveBackendExecutable } from './cli-status.js';
import {
  cancelCliBackend,
  resolveBin,
  runCliBackend,
  type CliBackendConfig,
} from './cli-process.js';

const CHATGPT_MODEL_BLOCKED =
  /not supported when using Codex with a ChatGPT account/i;

export async function codexCliConfig(): Promise<CliBackendConfig> {
  const sandbox =
    process.env.CODEX_SANDBOX?.trim() ||
    (cliSkipPermissionsEnabled()
      ? 'danger-full-access'
      : 'workspace-write');
  const resolved =
    (await resolveBackendExecutable('codex')) ||
    resolveBin(['CODEX_BIN'], 'codex');

  return {
    id: 'codex',
    label: 'Codex',
    buildCommand(bundle, input: AgentRunInput) {
      const { model, effort } = cliModelFlags(input.modelSelection);
      const args = [
        'exec',
        '--sandbox',
        codexSandboxMode(input.readOnly, sandbox),
        '--json',
        '--skip-git-repo-check',
        '-c',
        'approval_policy=never',
      ];
      if (process.env.CODEX_TRUST !== '0') args.push('--trust');
      if (model) {
        args.push('--model', model);
      }
      if (effort) {
        args.push('-c', `model_reasoning_effort=${effort}`);
      }
      // Codex não tem --append-system-prompt; harness já vem em bundle.prompt.
      args.push(bundle.prompt);
      return {
        command: resolved,
        args,
      };
    },
    mapProgressLine(stream, line, previous) {
      const carry = (
        progress: AgentProgress,
        update?: { snapshot?: string | null },
      ) => withAssistantText(progress, previous, update);

      if (stream === 'stderr') {
        const trimmed = line.trim();
        if (!trimmed) return null;
        if (/reading additional input from stdin/i.test(trimmed)) {
          return carry({
            phase: 'Codex: preparando…',
            detail: null,
            toolName: 'codex',
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          });
        }
        return carry({
          phase: `Codex: ${trimmed.slice(0, 160)}`,
          detail: null,
          toolName: 'codex',
          lastEventAt: new Date().toISOString(),
          eventCount: (previous?.eventCount ?? 0) + 1,
        });
      }
      try {
        const event = JSON.parse(line) as {
          type?: string;
          message?: string;
          item?: { type?: string; text?: string; command?: string };
          error?: { message?: string };
        };
        const type = event.type ?? '';
        if (type === 'error' || type === 'turn.failed') {
          const message =
            event.message ||
            event.error?.message ||
            'falha no turno';
          return carry({
            phase: `Codex: ${message.slice(0, 160)}`,
            detail: message.slice(0, 400),
            toolName: 'codex',
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          });
        }
        if (type === 'thread.started') {
          return carry({
            phase: 'Codex: sessão iniciada…',
            detail: null,
            toolName: 'codex',
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          });
        }
        if (
          type === 'item.started' ||
          type === 'item.updated' ||
          type === 'item.completed'
        ) {
          const itemType = event.item?.type ?? 'item';
          const itemText = event.item?.text?.trim() || '';
          const detail =
            event.item?.command?.trim() ||
            itemText.slice(0, 200) ||
            null;
          const isAgentMessage = itemType === 'agent_message' && itemText;
          return carry(
            {
              phase: `Codex: ${itemType}`,
              detail,
              toolName: itemType,
              lastEventAt: new Date().toISOString(),
              eventCount: (previous?.eventCount ?? 0) + 1,
            },
            isAgentMessage ? { snapshot: itemText } : undefined,
          );
        }
        if (type === 'turn.started') {
          return carry({
            phase: 'Codex: turno iniciado…',
            detail: null,
            toolName: null,
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          });
        }
        if (type === 'turn.completed') {
          return carry({
            phase: 'Codex: turno concluído',
            detail: null,
            toolName: 'codex',
            lastEventAt: new Date().toISOString(),
            eventCount: (previous?.eventCount ?? 0) + 1,
          });
        }
      } catch {
        // não é JSON
      }
      return null;
    },
    extractSummary(stdout) {
      const messages: string[] = [];
      const errors: string[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const event = JSON.parse(trimmed) as {
            type?: string;
            message?: string;
            item?: { type?: string; text?: string };
            error?: { message?: string };
          };
          if (
            event.item?.type === 'agent_message' &&
            event.item.text?.trim()
          ) {
            messages.push(event.item.text.trim());
          }
          const errMsg = event.message || event.error?.message;
          if (
            errMsg &&
            (event.type === 'error' || event.type === 'turn.failed')
          ) {
            errors.push(errMsg.trim());
          }
        } catch {
          // skip
        }
      }
      if (messages.length > 0) return messages.join('\n\n');
      if (errors.length > 0) return [...new Set(errors)].join('\n');
      return null;
    },
  };
}

function usedExplicitModel(input: AgentRunInput): boolean {
  const id = input.modelSelection?.id?.trim();
  return Boolean(id && id !== 'auto' && id !== 'auto-smart');
}

export const codexBackend: AgentBackend = {
  id: 'codex',
  label: 'Codex',
  supportsModels: true,
  enforcesReadOnly: true,

  async run(orderId, input) {
    const cfg = await codexCliConfig();
    const first = await runCliBackend(orderId, input, cfg);
    if (
      first.ok ||
      first.cancelled ||
      !usedExplicitModel(input) ||
      !CHATGPT_MODEL_BLOCKED.test(first.summary)
    ) {
      return first;
    }

    // Conta ChatGPT: só o modelo padrão funciona — repete sem --model.
    try {
      await input.onProgress?.({
        phase:
          'Codex: modelo não disponível na conta ChatGPT — usando o padrão…',
        detail: input.modelSelection?.id ?? null,
        toolName: 'codex',
        lastEventAt: new Date().toISOString(),
        eventCount: 1,
      });
    } catch {
      // best-effort
    }

    const retryInput: AgentRunInput = {
      ...input,
      modelSelection: {
        id: 'auto',
        params: input.modelSelection?.params,
      },
    };
    const second = await runCliBackend(orderId, retryInput, await codexCliConfig());
    if (!second.ok) return second;

    const note =
      `Nota: o modelo “${input.modelSelection?.id}” não é suportado com conta ChatGPT; usei o padrão da conta.\n\n`;
    const result: AgentRunResult = {
      ...second,
      summary: `${note}${second.summary}`.slice(0, 4000),
    };
    return result;
  },

  cancel(orderId) {
    return cancelCliBackend(orderId);
  },
};
