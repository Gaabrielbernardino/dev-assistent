import { afterEach, describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionService } from './session.service.js';
import { ANTIGRAVITY_GEMINI_FAILOVER_MODEL } from '../agent/agent-quota.js';

const dataDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../data',
);
const sessionFile = path.join(dataDir, 'session.json');

function makeProjectsService() {
  return {
    getBySlug: vi.fn(async () => null),
    list: vi.fn(async () => []),
  };
}

describe('SessionService provider/model failover', () => {
  afterEach(async () => {
    await rm(sessionFile, { force: true });
  });

  it('não clobber o modelo ao setAgentProvider com o mesmo provider', async () => {
    const service = new SessionService(makeProjectsService() as never);
    await service.setAgentProvider('antigravity');
    await service.setModelSelection({
      id: ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
      params: [...ANTIGRAVITY_GEMINI_FAILOVER_MODEL.params],
    });

    const again = await service.setAgentProvider('antigravity');
    expect(again.modelSelection?.id).toBe(
      ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
    );
  });

  it('provider → modelo (ordem do failover Gemini) persiste Gemini', async () => {
    const service = new SessionService(makeProjectsService() as never);
    // Sessão com Claude no Antigravity (como no chip da mesa).
    await service.setAgentProvider('antigravity');
    await service.setModelSelection({
      id: 'claude-sonnet-3-5',
      params: [{ id: 'effort', value: 'high' }],
    });

    // Ordem correta do tryQuotaFailover.
    await service.setAgentProvider('antigravity');
    const view = await service.setModelSelection({
      id: ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
      params: [...ANTIGRAVITY_GEMINI_FAILOVER_MODEL.params],
    });

    expect(view.agentProvider).toBe('antigravity');
    expect(view.modelSelection?.id).toBe(
      ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
    );
    expect(view.modelSelectionByProvider?.antigravity?.id).toBe(
      ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
    );
  });

  it('modelo → provider (ordem antiga) com agentProvider null restaurava Claude', async () => {
    const service = new SessionService(makeProjectsService() as never);
    await service.setAgentProvider('antigravity');
    await service.setModelSelection({
      id: 'claude-sonnet-3-5',
      params: [{ id: 'effort', value: 'high' }],
    });
    // Simula mesa sem pin explícito (agentProvider null) mas byProvider
    // ainda com Claude — cenário que a ordem antiga quebrava.
    const storeMod = await import('./session.store.js');
    const store = new storeMod.SessionStore();
    const current = await store.read();
    await store.write({
      ...current,
      agentProvider: null,
      modelSelection: {
        id: 'claude-sonnet-3-5',
        params: [{ id: 'effort', value: 'high' }],
      },
      modelSelectionByProvider: {
        antigravity: {
          id: 'claude-sonnet-3-5',
          params: [{ id: 'effort', value: 'high' }],
        },
      },
    });

    // Ordem antiga: setModelSelection(Gemini) depois setAgentProvider.
    await service.setModelSelection({
      id: ANTIGRAVITY_GEMINI_FAILOVER_MODEL.id,
      params: [...ANTIGRAVITY_GEMINI_FAILOVER_MODEL.params],
    });
    const clobbered = await service.setAgentProvider('antigravity');
    // Com agentProvider null, byProvider['antigravity'] ainda era Claude —
    // setAgentProvider restaura Claude. Por isso o failover deve fazer
    // provider primeiro, depois modelo.
    expect(clobbered.modelSelection?.id).toBe('claude-sonnet-3-5');
  });
});
