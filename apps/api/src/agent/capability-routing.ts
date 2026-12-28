import type { Capability } from '../build/build.types.js';
import type { AgentBackendId } from './backend.js';
import { isAgentBackendId } from './backend.js';

/** Versão da tabela: muda se a ordem de preferência mudar. */
export const ROUTING_POLICY_VERSION = 1;

export type RoutingReason =
  | 'preferred'
  | 'pinned_order'
  | 'pinned_session'
  | 'pinned_project'
  | 'fallback_not_ready'
  | 'fallback_quota';

export type RoutingDecision = {
  capability: Capability;
  /** null = nenhum agente pronto. */
  provider: AgentBackendId | null;
  /** `direct_git` permanece só em solicitações antigas persistidas. */
  reason: RoutingReason | 'none_ready' | 'direct_git';
  fallbackFrom: AgentBackendId | null;
  policyVersion: number;
  /** Texto curto para notificação não bloqueante (só em fallback). */
  notice: string | null;
};

export type RoutingPins = {
  /** “Usa o Codex” na solicitação. */
  order?: AgentBackendId | null;
  session?: AgentBackendId | null;
  project?: AgentBackendId | null;
};

export type RoutingInput = {
  capability: Capability;
  pins?: RoutingPins;
  /** Agentes prontos (instalados + autenticados). */
  ready: ReadonlySet<AgentBackendId> | readonly AgentBackendId[];
  /** Agentes com cota esgotada / rate-limit; ainda “prontos”, mas pulados. */
  quotaBlocked?: ReadonlySet<AgentBackendId> | readonly AgentBackendId[];
};

/**
 * Preferência fixa por capability (MVP). Ajuste aqui — não por UI.
 * `ollama` fica fora de propósito: modelo local só roda quando escolhido
 * no chip ou pedido na solicitação, nunca por roteamento/failover.
 * Git e instalação de pacotes no composer seguem o mesmo caminho do agente.
 */
export const CAPABILITY_PREFERENCE: Record<
  Capability,
  readonly AgentBackendId[]
> = {
  code: ['claude-code', 'cursor', 'codex', 'antigravity'],
  review: ['claude-code', 'codex', 'cursor', 'antigravity'],
  tests: ['claude-code', 'cursor', 'codex', 'antigravity'],
  ui: ['cursor', 'claude-code', 'antigravity', 'codex'],
  docs: ['claude-code', 'antigravity', 'cursor', 'codex'],
  research: ['antigravity', 'claude-code', 'cursor', 'codex'],
  git: ['claude-code', 'cursor', 'codex', 'antigravity'],
};

const PROVIDER_LABEL: Record<AgentBackendId, string> = {
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  codex: 'Codex',
  antigravity: 'Antigravity',
  ollama: 'Ollama',
};

const INTENT_CAPABILITY: Record<string, Capability> = {
  implement: 'code',
  review: 'review',
  question: 'research',
  commit: 'git',
  push: 'git',
  merge: 'git',
  delete: 'git',
  deploy: 'git',
};

/** Intent do orquestrador → capability do roteador. */
export function capabilityFromIntent(intent: string | null | undefined): Capability {
  if (!intent) return 'code';
  return INTENT_CAPABILITY[intent] ?? 'code';
}

function asSet(
  value: ReadonlySet<AgentBackendId> | readonly AgentBackendId[] | undefined,
): Set<AgentBackendId> {
  if (!value) return new Set();
  return value instanceof Set ? value : new Set(value);
}

/**
 * Escolhe o agente. Determinístico: mesma entrada ⇒ mesma saída.
 * Precedência: solicitação > sessão > projeto > tabela.
 * Nunca pede aceite.
 */
export function routeCapability(input: RoutingInput): RoutingDecision {
  const policyVersion = ROUTING_POLICY_VERSION;
  const { capability } = input;

  const ready = asSet(input.ready);
  const quotaBlocked = asSet(input.quotaBlocked);
  const pins = input.pins ?? {};

  const pin =
    pins.order != null
      ? ({ id: pins.order, reason: 'pinned_order' as const })
      : pins.session != null
        ? ({ id: pins.session, reason: 'pinned_session' as const })
        : pins.project != null
          ? ({ id: pins.project, reason: 'pinned_project' as const })
          : null;

  if (pin) {
    return {
      capability,
      provider: pin.id,
      reason: pin.reason,
      fallbackFrom: null,
      policyVersion,
      notice: null,
    };
  }

  const preference = CAPABILITY_PREFERENCE[capability];
  const preferred = preference[0] ?? null;
  const usable = preference.filter((id) => ready.has(id) && !quotaBlocked.has(id));

  if (usable.length === 0) {
    const anyReady = preference.filter((id) => ready.has(id));
    if (anyReady.length === 0) {
      return {
        capability,
        provider: null,
        reason: 'none_ready',
        fallbackFrom: preferred,
        policyVersion,
        notice: preferred
          ? `Nenhum agente pronto para ${capability}. Configure ${PROVIDER_LABEL[preferred]} (ou outro da lista).`
          : `Nenhum agente pronto para ${capability}.`,
      };
    }
    // Todos os prontos estão sem cota — usa o primeiro pronto mesmo assim e avisa.
    const provider = anyReady[0];
    return {
      capability,
      provider,
      reason: 'fallback_quota',
      fallbackFrom: preferred && preferred !== provider ? preferred : null,
      policyVersion,
      notice: `${PROVIDER_LABEL[provider]} assumiu: preferidos sem cota para ${capability}.`,
    };
  }

  const provider = usable[0];
  if (provider === preferred) {
    return {
      capability,
      provider,
      reason: 'preferred',
      fallbackFrom: null,
      policyVersion,
      notice: null,
    };
  }

  const preferredBlockedByQuota = preferred != null && quotaBlocked.has(preferred);
  return {
    capability,
    provider,
    reason: preferredBlockedByQuota ? 'fallback_quota' : 'fallback_not_ready',
    fallbackFrom: preferred,
    policyVersion,
    notice: preferred
      ? `${PROVIDER_LABEL[provider]} assumiu: ${PROVIDER_LABEL[preferred]} ${
          preferredBlockedByQuota ? 'sem cota' : 'não está pronto'
        }.`
      : null,
  };
}

const PIN_ORDER_RES: Array<{ re: RegExp; id: AgentBackendId }> = [
  { re: /\b(?:usa|use|usar|com|pelo|pela)\s+(?:o\s+|a\s+)?claude(?:\s*code)?\b/, id: 'claude-code' },
  { re: /\b(?:usa|use|usar|com|pelo|pela)\s+(?:o\s+|a\s+)?codex\b/, id: 'codex' },
  { re: /\b(?:usa|use|usar|com|pelo|pela)\s+(?:o\s+|a\s+)?cursor\b/, id: 'cursor' },
  { re: /\b(?:usa|use|usar|com|pelo|pela)\s+(?:o\s+|a\s+)?antigravity\b/, id: 'antigravity' },
  { re: /\b(?:usa|use|usar|pelo)\s+(?:o\s+)?ollama\b/, id: 'ollama' },
];

/** “usa o Codex nesta solicitação” → pin de solicitação. */
export function parseOrderProviderPin(utterance: string): AgentBackendId | null {
  const text = utterance
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  for (const item of PIN_ORDER_RES) {
    if (item.re.test(text)) return item.id;
  }
  // Também aceita id cru no começo (“codex: …”).
  const prefix = /^([a-z0-9-]+)\s*[:：]\s*/.exec(text.trim());
  if (prefix && isAgentBackendId(prefix[1])) return prefix[1];
  return null;
}

export function providerLabel(id: AgentBackendId): string {
  return PROVIDER_LABEL[id];
}
