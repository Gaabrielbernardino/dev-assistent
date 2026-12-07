import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  PlanKind,
  ProviderAccountUsage,
  UsageBucket,
} from './account-usage.js';
import {
  CURSOR_SAFE_STORAGE_PREFIX,
  decodeCursorIdeToken,
} from './cursor-safe-storage.js';

const TOKEN_KEY = 'cursorAuth/accessToken';
const PROFILE_KEY = 'cursorAuth/cachedScopedProfile';
const MEMBERSHIP_KEY = 'cursorAuth/stripeMembershipType';

export type CursorUsageSummary = {
  billingCycleStart?: string;
  billingCycleEnd?: string;
  membershipType?: string;
  limitType?: string;
  isUnlimited?: boolean;
  individualUsage?: {
    plan?: {
      enabled?: boolean;
      used?: number;
      limit?: number;
      remaining?: number;
      autoPercentUsed?: number;
      apiPercentUsed?: number;
      totalPercentUsed?: number;
    };
    onDemand?: {
      enabled?: boolean;
      used?: number;
      limit?: number | null;
      remaining?: number | null;
    };
  };
};

export type CursorSessionAuth = {
  userId: string;
  cookieValue: string;
  source: 'ide-db' | 'agent-json' | 'env';
};

function roamingAppData(): string {
  return (
    process.env.APPDATA ||
    path.join(os.homedir(), 'AppData', 'Roaming')
  );
}

export function defaultCursorStateDbPath(): string {
  return path.join(
    roamingAppData(),
    'Cursor',
    'User',
    'globalStorage',
    'state.vscdb',
  );
}

export function defaultCursorAgentAuthPath(): string {
  return path.join(roamingAppData(), 'Cursor', 'auth.json');
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const json = Buffer.from(
      parts[1]!.replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    ).toString('utf8');
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function userIdFromIssuerSub(sub: string): string | null {
  const parts = sub.split('|');
  const id = parts[1]?.trim();
  return id || null;
}

function readItemTableValue(dbPath: string, key: string): string | null {
  if (!existsSync(dbPath)) return null;
  try {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const row = db
        .prepare('SELECT value FROM ItemTable WHERE key = ?')
        .get(key) as { value?: string } | undefined;
      const value = row?.value?.trim();
      return value || null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

function sessionFromToken(
  token: string,
  userIdHint: string | null,
  source: CursorSessionAuth['source'],
): CursorSessionAuth | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const userId =
    userIdHint ||
    (() => {
      const claims = decodeJwtPayload(trimmed);
      const sub = typeof claims?.sub === 'string' ? claims.sub : null;
      return sub ? userIdFromIssuerSub(sub) : null;
    })();

  if (!userId) return null;
  return {
    userId,
    cookieValue: `${userId}%3A%3A${trimmed}`,
    source,
  };
}

function normalizeEnvSessionCookie(raw: string): CursorSessionAuth | null {
  const value = raw.trim();
  if (!value) return null;
  if (/%3A%3A|::/.test(value)) {
    const cookieValue = value.includes('%3A%3A')
      ? value
      : value.replace('::', '%3A%3A');
    return {
      userId: cookieValue.split('%3A%3A')[0] || 'env',
      cookieValue,
      source: 'env',
    };
  }
  return sessionFromToken(value, null, 'env');
}

/** Lê sessão do Cursor IDE / cursor-agent na máquina (só leitura). */
export async function resolveCursorSessionAuth(): Promise<CursorSessionAuth | null> {
  const fromEnv =
    process.env.CURSOR_SESSION_TOKEN?.trim() ||
    process.env.WORKOS_CURSOR_SESSION_TOKEN?.trim();
  if (fromEnv) {
    const auth = normalizeEnvSessionCookie(fromEnv);
    if (auth) return auth;
  }

  const dbPath = defaultCursorStateDbPath();
  const accessTokenRaw = readItemTableValue(dbPath, TOKEN_KEY);
  if (accessTokenRaw) {
    const decoded = await decodeCursorIdeToken(accessTokenRaw, dbPath);
    if (!decoded) {
      // Token criptografado sem chave / plataforma sem suporte.
      return null;
    }
    const profileRaw = readItemTableValue(dbPath, PROFILE_KEY);
    let authId: string | null = null;
    if (profileRaw) {
      try {
        const profile = JSON.parse(profileRaw) as { authId?: string };
        authId = profile.authId?.trim() || null;
      } catch {
        authId = null;
      }
    }
    const userHint = authId ? userIdFromIssuerSub(authId) : null;
    const auth = sessionFromToken(decoded.token, userHint, 'ide-db');
    if (auth) return auth;
  }

  const agentPath = defaultCursorAgentAuthPath();
  if (existsSync(agentPath)) {
    try {
      const raw = JSON.parse(readFileSync(agentPath, 'utf8')) as {
        accessToken?: string;
      };
      if (raw.accessToken) {
        const auth = sessionFromToken(raw.accessToken, null, 'agent-json');
        if (auth) return auth;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export function readLocalCursorMembership(): string | null {
  return readItemTableValue(defaultCursorStateDbPath(), MEMBERSHIP_KEY);
}

export function hasEncryptedCursorIdeToken(): boolean {
  const raw = readItemTableValue(defaultCursorStateDbPath(), TOKEN_KEY);
  return Boolean(raw?.startsWith(CURSOR_SAFE_STORAGE_PREFIX));
}

function membershipPlanLabel(membershipType: string | undefined): {
  planLabel: string;
  planKind: PlanKind;
} {
  const raw = (membershipType || '').toLowerCase();
  if (raw.includes('pro')) return { planLabel: 'Pro', planKind: 'pro' };
  if (raw.includes('ultra')) return { planLabel: 'Ultra', planKind: 'pro' };
  if (raw.includes('business') || raw.includes('team')) {
    return { planLabel: 'Business', planKind: 'team' };
  }
  if (raw.includes('enterprise')) {
    return { planLabel: 'Enterprise', planKind: 'team' };
  }
  if (raw.includes('free') || raw.includes('hobby')) {
    return { planLabel: 'Free', planKind: 'free' };
  }
  if (raw) {
    return {
      planLabel: membershipType!.replace(/^./, (c) => c.toUpperCase()),
      planKind: 'pro',
    };
  }
  return { planLabel: 'Cursor', planKind: 'unknown' };
}

/** Converte usage-summary → buckets no estilo do painel Cursor. */
export function parseCursorUsageSummary(
  summary: CursorUsageSummary,
): {
  planLabel: string;
  planKind: PlanKind;
  buckets: UsageBucket[];
  detail: string | null;
} {
  const { planLabel, planKind } = membershipPlanLabel(summary.membershipType);
  const plan = summary.individualUsage?.plan;
  const resetAt = summary.billingCycleEnd ?? null;
  const buckets: UsageBucket[] = [];

  if (plan && typeof plan.autoPercentUsed === 'number') {
    buckets.push({
      id: 'cursor-models',
      label: 'Cursor Models',
      usedPercent: Math.round(plan.autoPercentUsed),
      remainingFraction: Math.max(0, 1 - plan.autoPercentUsed / 100),
      resetAt,
      window: '30d',
      description: 'Modelos Auto / Cursor inclusos no plano',
    });
  }
  if (plan && typeof plan.apiPercentUsed === 'number') {
    buckets.push({
      id: 'other-models',
      label: 'Other Models',
      usedPercent: Math.round(plan.apiPercentUsed),
      remainingFraction: Math.max(0, 1 - plan.apiPercentUsed / 100),
      resetAt,
      window: '30d',
      description: 'Modelos API / premium nomeados',
    });
  }
  if (plan && typeof plan.totalPercentUsed === 'number') {
    buckets.push({
      id: 'plan-total',
      label: 'Plano',
      usedPercent: Math.round(plan.totalPercentUsed),
      remainingFraction: Math.max(0, 1 - plan.totalPercentUsed / 100),
      resetAt,
      window: '30d',
      description:
        plan.limit != null
          ? `Usado ${plan.used ?? '—'}/${plan.limit} no ciclo`
          : null,
    });
  }

  return {
    planLabel,
    planKind,
    buckets,
    detail: summary.isUnlimited
      ? 'Plano sem limite rígido de uso incluso.'
      : null,
  };
}

export async function fetchCursorUsageSummary(
  cookieValue: string,
): Promise<CursorUsageSummary | null> {
  try {
    const res = await fetch('https://cursor.com/api/usage-summary', {
      method: 'GET',
      headers: {
        Cookie: `WorkosCursorSessionToken=${cookieValue}`,
        Origin: 'https://cursor.com',
        Referer: 'https://cursor.com/dashboard',
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'sec-ch-ua':
          '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as CursorUsageSummary;
  } catch {
    return null;
  }
}

export async function loadCursorAccountUsage(base: {
  label: string;
  ready: boolean;
  detail: string | null;
}): Promise<ProviderAccountUsage> {
  const updatedAt = new Date().toISOString();
  const localMembership = readLocalCursorMembership();
  const localPlan = membershipPlanLabel(localMembership ?? undefined);

  if (!base.ready) {
    return {
      provider: 'cursor',
      label: base.label,
      ready: false,
      planLabel: 'Não configurado',
      planKind: 'unknown',
      updatedAt,
      source: 'unavailable',
      detail: base.detail,
      buckets: [],
    };
  }

  const session = await resolveCursorSessionAuth();
  if (!session) {
    const encrypted = hasEncryptedCursorIdeToken();
    return {
      provider: 'cursor',
      label: base.label,
      ready: true,
      planLabel: localPlan.planLabel !== 'Cursor' ? localPlan.planLabel : 'API key',
      planKind:
        localPlan.planLabel !== 'Cursor' ? localPlan.planKind : 'api',
      updatedAt,
      source: 'inferred',
      detail: encrypted
        ? process.platform === 'win32'
          ? 'Login Cursor detectado (criptografado), mas a chave local não abriu. Defina CURSOR_SESSION_TOKEN ou reabra o Cursor logado.'
          : 'Login Cursor criptografado nesta máquina; cotas Pro exigem CURSOR_SESSION_TOKEN (cookie Workos) ou sessão cursor-agent.'
        : 'API key ok, mas sem sessão do IDE para cotas Pro. Abra o Cursor logado nesta máquina (ou defina CURSOR_SESSION_TOKEN).',
      buckets: [],
    };
  }

  const summary = await fetchCursorUsageSummary(session.cookieValue);
  if (!summary) {
    return {
      provider: 'cursor',
      label: base.label,
      ready: true,
      planLabel: localPlan.planLabel !== 'Cursor' ? localPlan.planLabel : 'API key',
      planKind:
        localPlan.planLabel !== 'Cursor' ? localPlan.planKind : 'api',
      updatedAt,
      source: 'unavailable',
      detail:
        'Sessão local encontrada, mas usage-summary falhou (login expirado?). Reabra o Cursor e faça login.',
      buckets: [],
    };
  }

  const parsed = parseCursorUsageSummary(summary);
  return {
    provider: 'cursor',
    label: base.label,
    ready: true,
    planLabel: parsed.planLabel,
    planKind: parsed.planKind,
    updatedAt,
    source: parsed.buckets.length > 0 ? 'live' : 'inferred',
    detail:
      parsed.detail ||
      `Cotas do dashboard Cursor (sessão ${session.source}).`,
    buckets: parsed.buckets,
  };
}
