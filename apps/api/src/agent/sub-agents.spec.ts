import { describe, expect, it, vi } from 'vitest';
import type {
  AgentBackend,
  AgentBackendId,
  AgentRunInput,
  AgentRunResult,
} from './backend.js';
import {
  buildSubAgentPrompt,
  MAX_SUB_AGENTS_PER_ORDER,
  SubAgentRunner,
  type SubAgentRequest,
} from './sub-agents.js';

const PARENT = {
  orderId: 'order-1',
  projectName: 'p',
  localPath: '/tmp/p',
};

function fakeBackend(
  id: AgentBackendId,
  readOnly: boolean,
  run: (orderId: string, input: AgentRunInput) => Promise<AgentRunResult>,
): AgentBackend {
  return {
    id,
    label: id,
    supportsModels: false,
    enforcesReadOnly: readOnly,
    run,
    cancel: vi.fn(async () => true),
  };
}

const ok = async (): Promise<AgentRunResult> => ({ ok: true, summary: 'achado' });
const research = (task = 't'): SubAgentRequest => ({
  capability: 'research',
  task,
});

function runner(
  backends: AgentBackend[],
  opts: {
    ready?: AgentBackendId[];
    quota?: AgentBackendId[];
    concurrency?: number;
    maxPerOrder?: number;
  } = {},
) {
  const byId = new Map(backends.map((b) => [b.id, b]));
  return new SubAgentRunner({
    getBackend: (id) => byId.get(id)!,
    readyBackends: async () => opts.ready ?? [...byId.keys()],
    quotaBlocked: () => opts.quota ?? [],
    concurrency: opts.concurrency,
    maxPerOrder: opts.maxPerOrder,
  });
}

describe('SubAgentRunner', () => {
  it('roda em backend read-only com readOnly=true e devolve resumo', async () => {
    const run = vi.fn((_id: string, _input: AgentRunInput) => ok());
    const r = runner([fakeBackend('claude-code', true, run)]);
    const [res] = await r.runBatch(PARENT, [research()]);
    expect(res).toMatchObject({
      status: 'done',
      provider: 'claude-code',
      summary: 'achado',
      subOrderId: 'order-1:sub:1',
    });
    expect(run.mock.calls[0][1]).toMatchObject({
      readOnly: true,
      intent: 'question',
    });
  });

  it('nunca usa backend que não impõe somente leitura', async () => {
    const unsafe = vi.fn(ok);
    const r = runner([
      fakeBackend('cursor', false, unsafe),
      fakeBackend('antigravity', false, unsafe),
    ]);
    const [res] = await r.runBatch(PARENT, [research()]);
    expect(res).toMatchObject({
      status: 'rejected',
      reason: 'no_read_only_backend',
    });
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('pula backend sem cota e cai no próximo read-only', async () => {
    const r = runner(
      [
        fakeBackend('claude-code', true, ok),
        fakeBackend('codex', true, ok),
      ],
      { quota: ['claude-code'] },
    );
    const [res] = await r.runBatch(PARENT, [
      { capability: 'review', task: 'x' },
    ]);
    expect(res.provider).toBe('codex');
  });

  it('rejeita capability fora de research/review e tarefa vazia', async () => {
    const run = vi.fn(ok);
    const r = runner([fakeBackend('claude-code', true, run)]);
    const res = await r.runBatch(PARENT, [
      { capability: 'code' as never, task: 'edite' },
      research('   '),
    ]);
    expect(res[0]).toMatchObject({ reason: 'invalid_capability' });
    expect(res[1]).toMatchObject({ reason: 'empty_task' });
    expect(run).not.toHaveBeenCalled();
  });

  it('limita a quantidade por Order entre lotes', async () => {
    const run = vi.fn(ok);
    const r = runner([fakeBackend('claude-code', true, run)]);
    const first = await r.runBatch(
      PARENT,
      Array.from({ length: MAX_SUB_AGENTS_PER_ORDER }, () => research()),
    );
    expect(first.every((x) => x.status === 'done')).toBe(true);
    const [extra] = await r.runBatch(PARENT, [research()]);
    expect(extra).toMatchObject({ status: 'rejected', reason: 'limit_per_order' });
    expect(run).toHaveBeenCalledTimes(MAX_SUB_AGENTS_PER_ORDER);
    // Outra Order tem o próprio teto.
    const [other] = await r.runBatch({ ...PARENT, orderId: 'order-2' }, [research()]);
    expect(other.status).toBe('done');
  });

  it('respeita o limite de concorrência', async () => {
    let live = 0;
    let peak = 0;
    const run = async (): Promise<AgentRunResult> => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((resolve) => setTimeout(resolve, 10));
      live -= 1;
      return { ok: true, summary: 'ok' };
    };
    const r = runner([fakeBackend('claude-code', true, run)], {
      concurrency: 2,
    });
    const res = await r.runBatch(PARENT, [research(), research(), research()]);
    expect(res.map((x) => x.status)).toEqual(['done', 'done', 'done']);
    expect(peak).toBe(2);
  });

  it('falha de um sub-agent não derruba os outros', async () => {
    let n = 0;
    const run = async (): Promise<AgentRunResult> => {
      n += 1;
      if (n === 1) throw new Error('boom');
      return { ok: true, summary: 'ok' };
    };
    const r = runner([fakeBackend('claude-code', true, run)]);
    const res = await r.runBatch(PARENT, [research(), research()]);
    expect(res.map((x) => x.status).sort()).toEqual(['done', 'failed']);
  });

  it('cancelAll cancela os sub-agents em execução da Order', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const backend = fakeBackend('claude-code', true, async () => {
      await gate;
      return { ok: false, cancelled: true, summary: 'parado' };
    });
    const r = runner([backend]);
    const pending = r.runBatch(PARENT, [research()]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await r.cancelAll('order-1');
    expect(backend.cancel).toHaveBeenCalledWith('order-1:sub:1');
    release();
    const [res] = await pending;
    expect(res.status).toBe('cancelled');
  });

  it('cancelAll impede que pedidos ainda na fila iniciem', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const run = vi.fn(async (): Promise<AgentRunResult> => {
      await gate;
      return { ok: false, cancelled: true, summary: 'parado' };
    });
    const r = runner([fakeBackend('claude-code', true, run)], {
      concurrency: 1,
    });
    const pending = r.runBatch(PARENT, [research(), research()]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await r.cancelAll('order-1');
    r.forget('order-1');
    release();
    const res = await pending;
    expect(res.map((x) => x.status)).toEqual(['cancelled', 'cancelled']);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('SubAgentRunner — timeout, eventos e validação', () => {
  it('cancela e marca failed quando estoura o tempo', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const backend = fakeBackend('claude-code', true, async () => {
      await gate;
      return { ok: false, cancelled: true, summary: '' };
    });
    (backend.cancel as ReturnType<typeof vi.fn>).mockImplementation(
      async () => {
        release();
        return true;
      },
    );
    const byId = new Map([[backend.id, backend]]);
    const r = new SubAgentRunner({
      getBackend: (id) => byId.get(id)!,
      readyBackends: async () => ['claude-code'],
      quotaBlocked: () => [],
      timeoutMs: 20,
    });
    const [res] = await r.runBatch(PARENT, [research()]);
    expect(backend.cancel).toHaveBeenCalledWith('order-1:sub:1');
    expect(res.status).toBe('failed');
    expect(res.summary).toMatch(/Tempo esgotado/);
  });

  it('emite started/finished para a Order pai', async () => {
    const events: Array<{ parent: string; type: string }> = [];
    const backend = fakeBackend('claude-code', true, ok);
    const byId = new Map([[backend.id, backend]]);
    const r = new SubAgentRunner({
      getBackend: (id) => byId.get(id)!,
      readyBackends: async () => ['claude-code'],
      quotaBlocked: () => [],
      onEvent: (parent, event) => events.push({ parent, type: event.type }),
    });
    await r.runBatch(PARENT, [research('investigar x')]);
    expect(events).toEqual([
      { parent: 'order-1', type: 'started' },
      { parent: 'order-1', type: 'finished' },
    ]);
  });

  it('rejeita task que não é string sem lançar', async () => {
    const r = runner([fakeBackend('claude-code', true, ok)]);
    const [res] = await r.runBatch(PARENT, [
      { capability: 'research', task: 42 as unknown as string },
    ]);
    expect(res).toMatchObject({ status: 'rejected', reason: 'empty_task' });
  });
});

describe('buildSubAgentPrompt', () => {
  it('declara somente leitura e inclui a tarefa', () => {
    const text = buildSubAgentPrompt(
      { capability: 'review', task: 'ver diff', context: 'ctx' },
      'pedido',
    );
    expect(text).toMatch(/SOMENTE LEITURA/);
    expect(text).toContain('Tarefa: ver diff');
    expect(text).toContain('ctx');
    expect(text).toContain('pedido');
  });
});
