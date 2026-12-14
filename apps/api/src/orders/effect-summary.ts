import {
  isDirectGitWorkflow,
  resolveDirectGitPlan,
} from '../agent/direct-git.js';
import type { Order } from './order.types.js';

export type OrderEffect = {
  /** “Vou …” — o que a execução vai fazer, em linguagem humana. */
  effectSummary: string | null;
  /** “Não vou …” — só limites garantidos pelo código ou instruídos ao agente. */
  limitsSummary: string | null;
};

type EffectInput = Pick<
  Order,
  | 'status'
  | 'utterance'
  | 'projectSlug'
  | 'intent'
  | 'interpretedAction'
  | 'gitBranch'
  | 'commitMessage'
>;

const AGENT_SAFE_INTENTS = new Set([
  'review',
  'question',
  'implement',
  'unknown',
]);

const NO_GIT_WRITE_LIMIT = 'Não vou fazer commit, push nem merge.';

const UTTERANCE_PREVIEW_MAX = 80;

const FORCE_PUSH_RE = /\bforce\s*push\b/i;

function preview(utterance: string): string {
  const text = utterance.replace(/\s+/g, ' ').trim();
  if (text.length <= UTTERANCE_PREVIEW_MAX) return text;
  return `${text.slice(0, UTTERANCE_PREVIEW_MAX - 1).trimEnd()}…`;
}

function onBranch(branch: string | null): string {
  return branch ? ` na branch ${branch}` : '';
}

function withMessage(message: string | null): string {
  const text = message?.trim();
  return text ? ` com a mensagem “${text}”` : '';
}

export function describeOrderEffect(order: EffectInput): OrderEffect {
  if (order.status === 'error') {
    return { effectSummary: null, limitsSummary: null };
  }

  const project = order.projectSlug;
  if (!project) {
    if (order.status !== 'needs_confirmation') {
      return { effectSummary: null, limitsSummary: null };
    }
    return {
      effectSummary: 'Nada roda até você escolher o projeto.',
      limitsSummary: null,
    };
  }

  const intent = order.intent ?? 'unknown';
  if (intent === 'unknown' && order.status === 'needs_confirmation') {
    return {
      effectSummary: 'Nada roda até você dizer qual ação quer.',
      limitsSummary: null,
    };
  }

  const gitPlan = resolveDirectGitPlan(intent, order.utterance);
  if (isDirectGitWorkflow(gitPlan)) {
    const branch = onBranch(order.gitBranch);
    const message = withMessage(order.commitMessage);
    if (gitPlan.commit && gitPlan.push) {
      return {
        effectSummary: `Vou fazer commit${message} e push em ${project}${branch}.`,
        limitsSummary: 'Não vou fazer force push nem merge.',
      };
    }
    if (gitPlan.commit) {
      return {
        effectSummary: `Vou fazer commit das mudanças em ${project}${branch}${message}.`,
        limitsSummary: 'Não vou fazer push.',
      };
    }
    return {
      effectSummary: `Vou enviar os commits de ${project}${branch} para o remoto.`,
      limitsSummary: 'Não vou fazer force push.',
    };
  }
  if (gitPlan?.kind === 'command') {
    return {
      effectSummary: `Vou rodar ${gitPlan.label} em ${project}.`,
      limitsSummary: null,
    };
  }

  const request = `“${preview(order.utterance)}”`;
  switch (intent) {
    case 'review':
      return {
        effectSummary: `Vou revisar o código de ${project} e apontar problemas.`,
        limitsSummary: NO_GIT_WRITE_LIMIT,
      };
    case 'question':
      return {
        effectSummary: `Vou responder lendo o código de ${project}.`,
        limitsSummary: NO_GIT_WRITE_LIMIT,
      };
    case 'unknown':
      return {
        effectSummary: `Vou executar em ${project}: ${request}.`,
        limitsSummary: NO_GIT_WRITE_LIMIT,
      };
    case 'implement':
      return {
        effectSummary: `Vou alterar ${project}: ${request}.`,
        limitsSummary: NO_GIT_WRITE_LIMIT,
      };
    case 'commit':
      return {
        effectSummary: `Vou fazer commit em ${project}${onBranch(order.gitBranch)}${withMessage(order.commitMessage)}.`,
        limitsSummary: null,
      };
    case 'push':
      return {
        effectSummary: FORCE_PUSH_RE.test(order.utterance)
          ? `Vou fazer force push em ${project}${onBranch(order.gitBranch)} — isso reescreve o histórico remoto.`
          : `Vou fazer push de ${project}${onBranch(order.gitBranch)} para o remoto.`,
        limitsSummary: null,
      };
    case 'merge':
      return {
        effectSummary: `Vou fazer merge em ${project}${onBranch(order.gitBranch)}: ${request}.`,
        limitsSummary: null,
      };
    case 'delete':
      return {
        effectSummary: `Vou apagar em ${project}: ${request}.`,
        limitsSummary: null,
      };
    case 'deploy':
      return {
        effectSummary: `Vou publicar ${project}: ${request}.`,
        limitsSummary: null,
      };
    default:
      return {
        effectSummary: `Vou executar em ${project}: ${request}.`,
        limitsSummary: null,
      };
  }
}

export const LIMIT_VIOLATION_MESSAGE =
  'Atenção: o agente mudou o histórico git (commit, rebase ou troca de branch) numa solicitação que não autorizava isso. Revise antes de seguir.';

/** Se o HEAD mudou numa solicitação cujo limite proíbe escrita em git. */
export function detectGitLimitViolation(input: {
  intent: string | null;
  headBefore: string | null;
  headAfter: string | null;
}): boolean {
  if (!agentLimitsInstruction(input.intent)) return false;
  if (!input.headBefore || !input.headAfter) return false;
  return input.headBefore !== input.headAfter;
}

/**
 * Instrução ao agente que sustenta o `limitsSummary` mostrado ao usuário.
 * Só para intenções sem gate de alto impacto: as de alto impacto já foram
 * confirmadas explicitamente com o efeito completo.
 */
export function agentLimitsInstruction(intent: string | null): string | null {
  if (!intent || !AGENT_SAFE_INTENTS.has(intent)) return null;
  return 'Não faça git commit, git push, merge, rebase nem apague branches: essas ações exigem confirmação separada na mesa. Deixe as mudanças no working tree.';
}
