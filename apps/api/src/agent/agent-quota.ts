import type { AgentBackendId } from './backend.js';
import { isAgentBackendId } from './backend.js';

/** Máximo de trocas automáticas por cadeia de retry (evita loop). */
export const MAX_QUOTA_FAILOVERS = 3;

/**
 * Auth/token inválido do agente — também dispara failover (não adianta insistir).
 * Ex.: Cursor "Invalid Service Token".
 */
export function isAgentAuthError(
  message?: string | null,
  summary?: string | null,
): boolean {
  const text = `${message ?? ''}\n${summary ?? ''}`.toLowerCase();
  if (!text.trim()) return false;
  return (
    /\binvalid service token\b/.test(text) ||
    /\binvalid[_\s-]?api[_\s-]?key\b/.test(text) ||
    /\binvalid[_\s-]?token\b/.test(text) ||
    /\bunauthorized\b/.test(text) ||
    /\bauthentication\s+failed\b/.test(text) ||
    /\bapi[_\s-]?key\s+(inválid|invalid|missing|ausente)\b/.test(text) ||
    /\bcursor_api_key\s+não configurada\b/.test(text) ||
    /\bagent\b.*\b(not found|não encontrado|sem login|not logged)\b/.test(
      text,
    ) ||
    /\bcli\s+[“"]?agent[”"]?\s+não encontrado\b/.test(text)
  );
}

/**
 * Timeout do CLI com turno incompleto (ex.: Antigravity print-timeout 5m).
 * Vale a pena continuar noutro agente / mesmo agente com contexto parcial.
 */
export function isAgentTimeoutError(
  message?: string | null,
  summary?: string | null,
): boolean {
  const text = `${message ?? ''}\n${summary ?? ''}`.toLowerCase();
  if (!text.trim()) return false;
  return (
    /\bprint[_\s-]?timeout\b/.test(text) ||
    /\bturn still in progress\b/.test(text) ||
    /\bresponse is partial\b/.test(text) ||
    /\bprint timeout after\b/.test(text)
  );
}

/** Cota/rate-limit, auth quebrada ou timeout parcial → tentar outro agente. */
export function isProviderFailoverError(
  message?: string | null,
  summary?: string | null,
): boolean {
  return (
    isQuotaLimitError(message, summary) ||
    isAgentAuthError(message, summary) ||
    isAgentTimeoutError(message, summary)
  );
}

/**
 * Antigravity: cota de modelos third-party (Claude/etc.) — ainda dá para
 * continuar no mesmo agente com Gemini.
 */
export function isAntigravityThirdPartyQuota(
  message?: string | null,
  summary?: string | null,
): boolean {
  const text = `${message ?? ''}\n${summary ?? ''}`.toLowerCase();
  if (!text.trim()) return false;
  return (
    /\bthird[-\s]?party\s+quota\b/.test(text) ||
    // "5-hour third-party usage limit reached. Switch to Gemini models…"
    /\bthird[-\s]?party\s+(?:usage\s+)?limit\b/.test(text) ||
    /\b(?:please\s+)?switch\s+to\b[\s\S]{0,40}\bgemini\b/.test(text)
  );
}

export function isGeminiModelSelection(modelId?: string | null): boolean {
  const id = modelId?.trim().toLowerCase() ?? '';
  return id.includes('gemini');
}

/** Modelo Gemini padrão quando Antigravity pede troca por cota third-party. */
export const ANTIGRAVITY_GEMINI_FAILOVER_MODEL = {
  id: 'gemini-4-neon',
  params: [{ id: 'effort', value: 'high' }],
} as const;

/**
 * Detecta limite/cota/rate-limit em saída de CLI/SDK (PT/EN).
 * Ex.: "You've hit your 5-hour limit · resets 10pm"
 */
export function isQuotaLimitError(
  message?: string | null,
  summary?: string | null,
): boolean {
  const text = `${message ?? ''}\n${summary ?? ''}`.toLowerCase();
  if (!text.trim()) return false;
  return (
    /\b5[-\s]?hour\s+limit\b/.test(text) ||
    /\b7[-\s]?day\s+limit\b/.test(text) ||
    /\bhit your\b[\s\S]{0,40}\blimit\b/.test(text) ||
    /\byou'?ve hit\b[\s\S]{0,40}\blimit\b/.test(text) ||
    /\brate[_-\s]?limits?(?:ed)?\b/.test(text) ||
    // Antigravity: "Third-party quota reached. Please switch to Gemini…"
    /\bthird[-\s]?party\s+quota\b/.test(text) ||
    /\bquota\b[\s\S]{0,60}\b(exceeded|exhausted|reached|esgotad\w*|atingid\w*)/.test(
      text,
    ) ||
    /\b(exceeded|exhausted|reached)\b[\s\S]{0,40}\b(quota|limit|cota|rate)\b/.test(
      text,
    ) ||
    /\blimit(?:e)?\b[\s\S]{0,40}\b(atingid\w*|esgotad\w*|excedid\w*|reached)\b/.test(
      text,
    ) ||
    /\b(cota|limite)\b[\s\S]{0,40}\b(esgotad\w*|atingid\w*|excedid\w*|atingiu)\b/.test(
      text,
    ) ||
    /\bplease switch to\b[\s\S]{0,40}\b(gemini|model)/.test(text) ||
    /\bresets?\s+(?:in\s+)?\d/.test(text) ||
    /\bresets?\s+\d{1,2}\s*(am|pm|:)/.test(text) ||
    /\busage\s+limit\b/.test(text) ||
    /\btoo many requests\b/.test(text) ||
    /\b429\b/.test(text) ||
    /\bresource_exhausted\b/.test(text) ||
    /\bquota_exceeded\b/.test(text)
  );
}

/** Tenta extrair “resets 10pm” / “Resets in 27h46m6s” → ms absoluto; senão +5h. */
export function estimateQuotaResetAtMs(
  text: string,
  nowMs = Date.now(),
): number {
  const lower = text.toLowerCase();
  const duration =
    /\bresets?\s+in\s+(\d+)\s*h(?:\s*(\d+)\s*m)?(?:\s*(\d+)\s*s)?/.exec(
      lower,
    ) ||
    /\bresets?\s+in\s+(\d+)\s*hours?/.exec(lower);
  if (duration) {
    const hours = Number(duration[1]) || 0;
    const minutes = Number(duration[2]) || 0;
    const seconds = Number(duration[3]) || 0;
    return (
      nowMs +
      hours * 3_600_000 +
      minutes * 60_000 +
      seconds * 1_000
    );
  }
  const clock = /\bresets?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/.exec(lower);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = clock[2] ? Number(clock[2]) : 0;
    const ampm = clock[3];
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    const d = new Date(nowMs);
    d.setSeconds(0, 0);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= nowMs) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  return nowMs + 5 * 60 * 60_000;
}

export type FailoverParentContext = {
  orderId: string;
  provider: AgentBackendId | 'local' | null;
  utterance: string;
  intent: string | null;
  agentSummary: string | null;
  agentProgressPhase: string | null;
  agentProgressDetail: string | null;
  /** Arquivos já alterados no worktree da cadeia (status path +stats). */
  worktreeFiles?: string[] | null;
};

/**
 * Bloco para priorSummaries do próximo agente: o que já rodou / mudou.
 */
export function formatQuotaFailoverContext(
  parent: FailoverParentContext,
): string {
  const provider =
    parent.provider && parent.provider !== 'local'
      ? parent.provider
      : 'agente anterior';
  const lines = [
    `Continuação da solicitação ${parent.orderId.slice(0, 8)} (agente anterior: ${provider}).`,
    'NÃO recomece do zero: continue o trabalho já feito no working tree.',
    `Solicitação original do usuário: ${parent.utterance.trim() || '(vazio)'}`,
  ];
  if (parent.intent) {
    lines.push(`Intenção: ${parent.intent}.`);
  }
  if (parent.agentProgressPhase || parent.agentProgressDetail) {
    lines.push(
      `Último progresso: ${[parent.agentProgressPhase, parent.agentProgressDetail]
        .filter(Boolean)
        .join(' — ')}`,
    );
  }
  const files = (parent.worktreeFiles ?? []).filter(Boolean);
  if (files.length > 0) {
    lines.push(
      `Working tree já alterado nesta cadeia (${files.length} arquivo(s)) — PRESERVE e continue:`,
    );
    for (const file of files.slice(0, 60)) {
      lines.push(`- ${file}`);
    }
    if (files.length > 60) {
      lines.push(`- … e mais ${files.length - 60} arquivo(s)`);
    }
  }
  if (parent.agentSummary?.trim()) {
    lines.push('Resumo / saída parcial do agente anterior:');
    lines.push(parent.agentSummary.trim().slice(0, 6000));
  }
  lines.push(
    'Antes de editar de novo: git status e git diff. Preserve mudanças úteis; só corrija o que faltar.',
  );
  return lines.join('\n');
}

export function asAgentBackendId(
  value: string | null | undefined,
): AgentBackendId | null {
  if (!value) return null;
  return isAgentBackendId(value) ? value : null;
}
