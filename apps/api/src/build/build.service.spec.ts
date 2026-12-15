import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '../orders/order.types.js';
import { BuildService, isRepoEmpty } from './build.service.js';

describe('BuildService', () => {
  let dataDir: string;
  let repoDir: string;
  let prevDataDir: string | undefined;
  let orders: Map<string, Partial<Order>>;
  let ordersService: {
    create: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    listOrdersForBuildStep: ReturnType<typeof vi.fn>;
  };
  let service: BuildService;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'build-data-'));
    repoDir = await mkdtemp(path.join(tmpdir(), 'build-repo-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = dataDir;

    orders = new Map();
    let seq = 0;
    ordersService = {
      create: vi.fn(async (dto: { workSessionId?: string | null }, options: { interpretation?: { status: string } }) => {
        seq += 1;
        const order = {
          id: `order-${seq}`,
          status: options.interpretation?.status ?? 'accepted_stub',
          workSessionId: dto.workSessionId ?? 'ws-1',
        } as Partial<Order>;
        orders.set(order.id!, order);
        return order;
      }),
      getById: vi.fn(async (id: string) => orders.get(id)),
      cancel: vi.fn(async (id: string) => {
        const order = orders.get(id)!;
        order.status = 'cancelled';
        return order;
      }),
      listOrdersForBuildStep: vi.fn(async () => []),
    };
    const projectsService = {
      getBySlug: vi.fn(async (slug: string) =>
        slug === 'tarefas'
          ? {
              slug,
              localPath: repoDir,
              methodologyId: 'auto',
              currentStageId: 'mvp',
              stageHistory: [],
            }
          : null,
      ),
    };
    const sessionService = { getActiveProjectSlug: vi.fn(async () => 'tarefas') };
    const workSessionsService = { getById: vi.fn() };
    service = new BuildService(
      ordersService as never,
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
    );
  });

  afterEach(async () => {
    if (prevDataDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
    else process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    await rm(dataDir, { recursive: true, force: true });
    await rm(repoDir, { recursive: true, force: true });
  });

  it('C1: cria plano aguardando confirmação sem disparar solicitação', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas com login' });
    expect(goal.status).toBe('awaiting_plan_confirmation');
    expect(goal.projectSlug).toBe('tarefas');
    expect(goal.steps.length).toBeGreaterThanOrEqual(3);
    expect(goal.steps.length).toBeLessThanOrEqual(7);
    expect(goal.steps[0].title).toBe('Estrutura inicial');
    expect(goal.steps.every((s) => s.status === 'pending')).toBe(true);
    expect(ordersService.create).not.toHaveBeenCalled();
    expect((await service.list('tarefas')).map((g) => g.id)).toEqual([goal.id]);
  });

  it('repo com arquivos não ganha passo de estrutura inicial', async () => {
    await writeFile(path.join(repoDir, 'package.json'), '{}');
    const goal = await service.create({ utterance: 'exportar tarefas em CSV' });
    expect(goal.steps[0].title).toBe('Funcionalidade principal');
  });

  it('C2: confirmar plano cria solicitação do passo 1 ligado ao objetivo', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas' });
    const confirmed = await service.confirmPlan(goal.id);

    expect(confirmed.status).toBe('active');
    expect(confirmed.planConfirmedAt).not.toBeNull();
    expect(ordersService.create).toHaveBeenCalledTimes(1);
    const [dto, options] = ordersService.create.mock.calls[0];
    expect(dto.projectSlug).toBe('tarefas');
    expect(dto.utterance).toContain('Passo 1/');
    expect(options.buildStepRef).toEqual({ goalId: goal.id, stepId: goal.steps[0].id });
    expect(options.interpretation).toMatchObject({
      intent: 'implement',
      status: 'accepted_stub',
      highImpact: false,
    });
    expect(confirmed.steps[0].orderIds).toEqual(['order-1']);
    expect(confirmed.steps[0].status).toBe('running');
    expect(confirmed.steps.slice(1).every((s) => s.orderIds.length === 0)).toBe(true);
  });

  it('status do passo e marco vem da solicitação', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas' });
    await service.confirmPlan(goal.id);
    orders.get('order-1')!.status = 'done';
    const after = await service.getById(goal.id);
    expect(after.steps[0].status).toBe('done');
    expect(after.milestones[0].status).toBe('done');
    expect(after.milestones[0].evidence).toContain('declarado');
    expect(after.status).toBe('active');
    // B10: ao ler um objetivo com passo 1 done, o passo 2 já começa.
    expect(after.steps[1].orderIds).toEqual(['order-2']);
  });

  it('C23: após passo done, advance inicia o próximo sem novo aceite de plano', async () => {
    const goal = await service.create({ utterance: 'exportar CSV' });
    await service.confirmPlan(goal.id);
    expect(ordersService.create).toHaveBeenCalledTimes(1);
    orders.get('order-1')!.status = 'done';
    const advanced = await service.advance(goal.id);
    expect(ordersService.create).toHaveBeenCalledTimes(2);
    expect(advanced.steps[1].orderIds).toEqual(['order-2']);
    expect(advanced.steps[1].status).toBe('running');
  });

  it('Borda B3: não avança se o passo anterior falhou', async () => {
    const goal = await service.create({ utterance: 'exportar CSV' });
    await service.confirmPlan(goal.id);
    orders.get('order-1')!.status = 'failed';
    await expect(service.advance(goal.id)).rejects.toBeInstanceOf(ConflictException);
    expect(ordersService.create).toHaveBeenCalledTimes(1);
  });

  it('C3: cancelar antes de confirmar não cria solicitações', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas' });
    const cancelled = await service.cancel(goal.id);
    expect(cancelled.status).toBe('cancelled');
    expect(ordersService.create).not.toHaveBeenCalled();
    await expect(service.confirmPlan(goal.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('cancelar objetivo ativo cancela a solicitação em andamento', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas' });
    await service.confirmPlan(goal.id);
    await service.cancel(goal.id);
    expect(ordersService.cancel).toHaveBeenCalledWith('order-1');
  });

  it('B1: objetivo vazio é rejeitado', async () => {
    await expect(service.create({ utterance: '   ' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('projeto inexistente é rejeitado', async () => {
    await expect(
      service.create({ utterance: 'app', projectSlug: 'nao-existe' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('C4: aplicar receita cria objetivo aguardando confirmação com os passos da receita', async () => {
    const goal = await service.applyRecipe('login', { utterance: 'aplica a receita login' });
    expect(goal.status).toBe('awaiting_plan_confirmation');
    expect(goal.recipeId).toBe('auth');
    expect(goal.plannerId).toBe('recipe:auth');
    expect(goal.steps.map((s) => s.title)).toEqual(['Login e autenticação', 'Testes do login']);
    expect(goal.steps.every((s) => s.recipeId === 'auth')).toBe(true);
    expect(ordersService.create).not.toHaveBeenCalled();

    await service.confirmPlan(goal.id);
    expect(ordersService.create).toHaveBeenCalledTimes(1);
  });

  it('C5: receita inexistente explica e sugere parecidas', async () => {
    await expect(service.applyRecipe('autentcação', {})).rejects.toThrow(
      /não existe\. Parecidas: auth/,
    );
  });

  it('B2: confirmar duas vezes não cria segunda solicitação', async () => {
    const goal = await service.create({ utterance: 'Quero um app de tarefas' });
    await service.confirmPlan(goal.id);
    const again = await service.confirmPlan(goal.id);
    expect(again.status).toBe('active');
    expect(ordersService.create).toHaveBeenCalledTimes(1);
  });

  it('C24: alto impacto contíguo vira um aceite listando cada ação', async () => {
    const { readFile, writeFile } = await import('node:fs/promises');
    const goal = await service.create({ utterance: 'exportar CSV' });
    expect(goal.steps.length).toBeGreaterThanOrEqual(2);

    const goalsPath = path.join(dataDir, 'build-goals.json');
    const stored = JSON.parse(await readFile(goalsPath, 'utf8')) as typeof goal[];
    const target = stored.find((item) => item.id === goal.id)!;
    target.steps[0] = {
      ...target.steps[0],
      highImpact: true,
      effectSummary: 'Vou fazer commit com a mensagem “export CSV”.',
      limitsSummary: null,
    };
    target.steps[1] = {
      ...target.steps[1],
      highImpact: true,
      effectSummary: 'Vou fazer push na branch atual.',
      limitsSummary: null,
    };
    await writeFile(goalsPath, JSON.stringify(stored, null, 2));

    const confirmed = await service.confirmPlan(goal.id);
    expect(ordersService.create).toHaveBeenCalledTimes(1);
    expect(confirmed.steps[0].orderIds).toEqual(['order-1']);
    expect(confirmed.steps[1].orderIds).toEqual(['order-1']);
    expect(confirmed.steps[0].status).toBe('needs_confirmation');
    expect(confirmed.steps[1].status).toBe('needs_confirmation');
    expect(confirmed.steps.slice(2).every((s) => s.orderIds.length === 0)).toBe(true);

    const [, options] = ordersService.create.mock.calls[0];
    expect(options.interpretation).toMatchObject({
      highImpact: true,
      status: 'needs_confirmation',
    });
    expect(options.interpretation.confirmationPrompt).toMatch(/1\./);
    expect(options.interpretation.confirmationPrompt).toMatch(/2\./);
    expect(options.interpretation.confirmationPrompt).toMatch(/commit/i);
    expect(options.interpretation.confirmationPrompt).toMatch(/push/i);
    expect(options.interpretation.confirmationPrompt).toMatch(/Recusar/);
  });
});

describe('isRepoEmpty', () => {
  it('pasta inexistente conta como vazia', async () => {
    expect(await isRepoEmpty(path.join(tmpdir(), 'nao-existe-build-xyz'))).toBe(true);
  });
});
