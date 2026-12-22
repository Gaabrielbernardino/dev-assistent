import { describe, expect, it } from 'vitest';
import {
  capabilityFromIntent,
  parseOrderProviderPin,
  routeCapability,
  ROUTING_POLICY_VERSION,
} from './capability-routing.js';

const ALL = ['claude-code', 'cursor', 'codex', 'antigravity'] as const;

describe('routeCapability', () => {
  it('C19: code com Claude pronto → preferred', () => {
    const a = routeCapability({ capability: 'code', ready: ALL });
    expect(a).toMatchObject({
      provider: 'claude-code',
      reason: 'preferred',
      fallbackFrom: null,
      policyVersion: ROUTING_POLICY_VERSION,
      notice: null,
    });
  });

  it('C20: preferido sem cota → fallback_quota', () => {
    const decision = routeCapability({
      capability: 'code',
      ready: ALL,
      quotaBlocked: ['claude-code'],
    });
    expect(decision).toMatchObject({
      provider: 'cursor',
      reason: 'fallback_quota',
      fallbackFrom: 'claude-code',
    });
    expect(decision.notice).toMatch(/Cursor assumiu/i);
  });

  it('C21: nenhum pronto → none_ready', () => {
    const decision = routeCapability({ capability: 'code', ready: [] });
    expect(decision).toMatchObject({
      provider: null,
      reason: 'none_ready',
      fallbackFrom: 'claude-code',
    });
    expect(decision.notice).toBeTruthy();
  });

  it('C22: pin de solicitação vence a tabela', () => {
    const decision = routeCapability({
      capability: 'code',
      ready: ALL,
      pins: { order: 'codex', session: 'cursor', project: 'claude-code' },
    });
    expect(decision).toMatchObject({
      provider: 'codex',
      reason: 'pinned_order',
      fallbackFrom: null,
    });
  });

  it('pin de sessão vence projeto e tabela', () => {
    expect(
      routeCapability({
        capability: 'code',
        ready: ALL,
        pins: { session: 'antigravity', project: 'cursor' },
      }),
    ).toMatchObject({ provider: 'antigravity', reason: 'pinned_session' });
  });

  it('pin de projeto vence a tabela', () => {
    expect(
      routeCapability({
        capability: 'ui',
        ready: ALL,
        pins: { project: 'codex' },
      }),
    ).toMatchObject({ provider: 'codex', reason: 'pinned_project' });
  });

  it('fallback_not_ready quando preferido ausente', () => {
    const decision = routeCapability({
      capability: 'code',
      ready: ['cursor', 'codex'],
    });
    expect(decision).toMatchObject({
      provider: 'cursor',
      reason: 'fallback_not_ready',
      fallbackFrom: 'claude-code',
    });
  });

  it('ui prefere Cursor quando pronto', () => {
    expect(routeCapability({ capability: 'ui', ready: ALL }).provider).toBe('cursor');
  });

  it('research prefere Antigravity', () => {
    expect(routeCapability({ capability: 'research', ready: ALL }).provider).toBe(
      'antigravity',
    );
  });

  it('git no composer roteia para o agente', () => {
    expect(routeCapability({ capability: 'git', ready: ALL })).toMatchObject({
      provider: 'claude-code',
      reason: 'preferred',
      fallbackFrom: null,
    });
  });

  it('C25: mesma entrada ⇒ mesma saída (determinismo)', () => {
    const input = {
      capability: 'tests' as const,
      ready: ['cursor', 'codex'] as const,
      quotaBlocked: ['claude-code'] as const,
    };
    expect(routeCapability(input)).toEqual(routeCapability(input));
  });
});

describe('capabilityFromIntent', () => {
  it('mapeia intents conhecidos', () => {
    expect(capabilityFromIntent('implement')).toBe('code');
    expect(capabilityFromIntent('review')).toBe('review');
    expect(capabilityFromIntent('question')).toBe('research');
    expect(capabilityFromIntent('commit')).toBe('git');
  });
});

describe('parseOrderProviderPin', () => {
  it('reconhece “usa o Codex”', () => {
    expect(parseOrderProviderPin('usa o Codex nesta solicitação')).toBe('codex');
    expect(parseOrderProviderPin('refatora o login com Claude Code')).toBe('claude-code');
    expect(parseOrderProviderPin('revisa com o Cursor')).toBe('cursor');
  });

  it('sem pin quando não pede agente', () => {
    expect(parseOrderProviderPin('refatora o login')).toBeNull();
  });
});
