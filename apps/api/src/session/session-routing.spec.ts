import { describe, expect, it, vi } from 'vitest';
import { SessionService } from './session.service.js';
import type { SessionStore } from './session.store.js';
import type { DeskSession } from './session.types.js';

/** Store em memória: não toca em disco (nem em apps/data). */
function makeStore(initial?: Partial<DeskSession>) {
  let state: DeskSession = {
    activeProjectSlug: null,
    activeWorkSessionId: null,
    modelSelection: null,
    modelSelectionByProvider: null,
    agentProvider: null,
    routingMode: 'manual',
    routingPreference: 'balanced',
    updatedAt: null,
    ...initial,
  };
  const store = {
    read: vi.fn(async () => state),
    write: vi.fn(async (next: DeskSession) => {
      state = next;
    }),
    update: vi.fn(
      async (
        mutator: (s: DeskSession) => DeskSession | Promise<DeskSession>,
      ) => {
        state = await mutator(state);
        return state;
      },
    ),
  };
  return store as unknown as SessionStore;
}

function makeService(initial?: Partial<DeskSession>) {
  const projects = { getBySlug: vi.fn(async () => null), list: vi.fn(async () => []) };
  return new SessionService(projects as never, makeStore(initial));
}

describe('SessionService routing (Manual / Inteligente)', () => {
  it('padrão é manual + equilibrado', async () => {
    const service = makeService();
    expect(await service.getRouting()).toEqual({
      mode: 'manual',
      preference: 'balanced',
    });
    const view = await service.getView();
    expect(view.routingMode).toBe('manual');
    expect(view.routingPreference).toBe('balanced');
  });

  it('troca modo e preferência de forma independente', async () => {
    const service = makeService();
    const smart = await service.setRouting({ mode: 'smart' });
    expect(smart.routingMode).toBe('smart');
    expect(smart.routingPreference).toBe('balanced');

    const economy = await service.setRouting({ preference: 'economy' });
    expect(economy.routingMode).toBe('smart');
    expect(economy.routingPreference).toBe('economy');
  });

  it('rejeita valores inválidos sem alterar o estado', async () => {
    const service = makeService();
    await expect(service.setRouting({ mode: 'auto' })).rejects.toThrow(
      /mode inválido/,
    );
    await expect(service.setRouting({ preference: 'cheap' })).rejects.toThrow(
      /preference inválida/,
    );
    expect(await service.getRouting()).toEqual({
      mode: 'manual',
      preference: 'balanced',
    });
  });

  it('o modo sobrevive a touchProject, troca de provider e clear', async () => {
    const service = makeService();
    await service.setRouting({ mode: 'smart', preference: 'quality' });

    await service.touchProject('meu-projeto');
    await service.setAgentProvider('codex');
    await service.setModelSelection({ id: 'auto' });
    expect(await service.getRouting()).toEqual({
      mode: 'smart',
      preference: 'quality',
    });

    const cleared = await service.clear();
    expect(cleared.routingMode).toBe('smart');
    expect(cleared.routingPreference).toBe('quality');
  });
});
