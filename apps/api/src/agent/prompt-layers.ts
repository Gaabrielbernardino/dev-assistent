import type { AgentRunAttachment } from './backend.js';
import { formatAttachmentsPromptBlock } from '../orders/order-attachments.js';
import { agentLimitsInstruction } from '../orders/effect-summary.js';
import { FOLLOWUPS_PROMPT_HINT } from './follow-ups.js';
import { shouldIncludeFollowUpsHint } from './harness-profile.js';

/**
 * Camadas do prompt do harness — sempre nesta ordem, cada uma opcional
 * exceto system + solicitação (system pode ir para --append-system-prompt):
 * 1. system
 * 2. projectPolicy (AGENTS.md / PROJETO — regras estáveis; skip em CLI nativo)
 * 3. sessionContext (resumo acumulado)
 * 4. skills (só sob demanda; skip em CLI nativo)
 * 5. mcps (só sob demanda; skip em CLI nativo)
 * 6. failover/priors
 * 7. anexos
 * 8. utterance
 */
export type AgentPromptLayers = {
  projectName: string;
  utterance: string;
  intent: string | null;
  /** Prefixo/regras base do Dev Assistant (system). */
  systemVariant?: 'cli' | 'cursor';
  projectPolicy?: string | null;
  sessionContextSummary?: string | null;
  skillsBlock?: string | null;
  mcpsBlock?: string | null;
  priorSummaries?: string[];
  attachments?: AgentRunAttachment[];
  /** Mensagem de commit confirmada na mesa. */
  commitMessage?: string | null;
  /** Extra lines já resolvidas (ex.: gitFast / limits) injetadas no system. */
  systemExtras?: string[];
  /**
   * Prompt fino CLI: omite System do `-p` (vai em append) e nunca inclui
   * política/skills/MCP mesmo se vierem preenchidos.
   */
  thinNativeCli?: boolean;
};

function section(title: string, body: string | null | undefined): string[] {
  const text = body?.trim();
  if (!text) return [];
  return ['', `## ${title}`, text];
}

/** Idioma padrão das respostas de todos os agentes. */
export const LANGUAGE_INSTRUCTION =
  'Responda sempre em português do Brasil (inclusive o resumo final e textos intermediários), mesmo que o código, o contexto ou instruções anteriores estejam em inglês — a menos que o usuário peça explicitamente outro idioma.';

function baseSystem(
  projectName: string,
  intent: string | null,
  variant: 'cli' | 'cursor',
  extras: string[],
): string {
  const intentHint = intent
    ? variant === 'cli'
      ? `Intenção detectada: ${intent}.`
      : `Intenção detectada pelo controlador: ${intent}.`
    : 'Intenção não classificada; interprete a solicitação.';

  const lines = [
    `Você é o agente de execução do Dev Assistant no projeto "${projectName}".`,
    intentHint,
    'Execute a solicitação do usuário neste repositório local.',
    LANGUAGE_INSTRUCTION,
  ];
  if (variant === 'cursor') {
    lines.push(
      'Respeite confirmações já dadas pelo usuário no controlador; não peça confirmação de novo salvo risco grave não previsto.',
    );
  }
  lines.push(
    'A verdade do trabalho está no repositório local: use ferramentas para ler/editar o código; não invente estado que não conferiu no disco.',
    'Ao terminar, devolva um resumo curto do que fez (arquivos tocados e resultado).',
  );
  if (variant === 'cursor') {
    lines.push(
      'Skills e MCPs só entram neste prompt quando a solicitação/contexto pedir — não assuma catálogo completo.',
    );
  }
  if (shouldIncludeFollowUpsHint(intent)) {
    lines.push(FOLLOWUPS_PROMPT_HINT);
  }
  lines.push(...extras);
  return lines.join('\n');
}

/** Harness curto da mesa (headless / limits / follow-ups) — para append ou System. */
export function buildAgentHarnessText(input: AgentPromptLayers): string {
  const variant = input.systemVariant ?? 'cli';
  const extras = input.systemExtras ?? [];
  const limits = agentLimitsInstruction(input.intent);
  const systemExtras = [...extras, ...(limits ? [limits] : [])];
  return baseSystem(input.projectName, input.intent, variant, systemExtras);
}

export function buildLayeredAgentPrompt(input: AgentPromptLayers): string {
  const thin = Boolean(input.thinNativeCli);
  const parts: string[] = [];

  if (!thin) {
    parts.push('## System', buildAgentHarnessText(input));
    parts.push(
      ...section(
        'Política do projeto',
        input.projectPolicy
          ? `Regras e memória estável (AGENTS.md / docs). Não confundir com skills/MCP.\n${input.projectPolicy.trim()}`
          : null,
      ),
    );
  }

  parts.push(
    ...section(
      'Contexto da sessão',
      input.sessionContextSummary
        ? `Resumo acumulado das solicitações anteriores (trechos das respostas; "[…]" marca trecho omitido — não é transcript completo).\n${input.sessionContextSummary.trim()}`
        : null,
    ),
  );

  if (!thin) {
    parts.push(...section('Skills (sob demanda)', input.skillsBlock));
    parts.push(...section('MCPs (sob demanda)', input.mcpsBlock));
  }

  parts.push(
    ...section(
      'Contexto adicional (failover)',
      input.priorSummaries && input.priorSummaries.length > 0
        ? input.priorSummaries
            .map((s, i) => `--- Bloco ${i + 1} ---\n${s}`)
            .join('\n\n')
        : null,
    ),
    ...formatAttachmentsPromptBlock(input.attachments),
    '',
    '## Solicitação do usuário',
    input.utterance,
  );

  const commitMessage = input.commitMessage?.trim();
  if (commitMessage) {
    parts.push('', `Mensagem de commit confirmada: “${commitMessage}”`);
  }

  return parts.join('\n');
}
