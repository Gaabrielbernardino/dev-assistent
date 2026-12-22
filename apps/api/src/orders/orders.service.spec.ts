import { ConflictException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OrdersService } from './orders.service.js';

const dataDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../data',
);
const ordersFile = path.join(dataDir, 'orders.json');

vi.mock('../agent/backends/registry.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../agent/backends/registry.js')>();
  const stub = {
    id: 'cursor' as const,
    label: 'Cursor',
    supportsModels: true,
    run: vi.fn(async () => ({
      ok: true,
      summary: 'Execução simulada nos testes.',
      runId: 'test-run',
    })),
    cancel: vi.fn(async () => false),
  };
  return {
    ...actual,
    getAgentBackend: vi.fn(() => stub),
  };
});

vi.mock('../agent/git-undo.js', () => ({
  captureUndoBaseline: vi.fn(async () => 'deadbeef'),
  readHeadSha: vi.fn(async () => 'head-sha'),
  restoreUndoBaseline: vi.fn(async () => ({
    ok: true,
    summary: 'undo simulado',
    recoveryRef: 'refs/dev-assistent/pre-undo/test',
  })),
  getCurrentBranch: vi.fn(async () => 'main'),
  isGitRepo: vi.fn(async () => false),
}));

vi.mock('../agent/ready-backends.js', () => ({
  listReadyBackendIds: vi.fn(async () => ['cursor']),
}));

const { interpretUtteranceMock } = vi.hoisted(() => ({
  interpretUtteranceMock: vi.fn(
    async (body: { utterance: string; activeProjectSlug?: string | null }) => {
      if (/commit|push/i.test(body.utterance)) {
        return {
          projectSlug: 'dev-assistent',
          intent: 'commit',
          interpretedAction: 'commit e push',
          confidence: 0.9,
          risk: 'high' as const,
          reason: 'Ação classificada como alto impacto',
          alternatives: ['commit', 'push', 'review'],
          highImpact: true,
          status: 'needs_confirmation',
          confirmationPrompt: 'Interpretei commit e push. Confirma?',
          message: null,
          interpretationErrorCode: 'high_impact_gate',
          source: (body as { source?: string }).source ?? 'text',
        };
      }
      return {
        projectSlug: body.activeProjectSlug ?? 'dev-assistent',
        intent: 'review',
        interpretedAction: 'review',
        confidence: 0.9,
        risk: 'low' as const,
        reason: 'Intenção e projeto identificados com confiança suficiente',
        alternatives: [],
        highImpact: false,
        status: 'accepted_stub',
        confirmationPrompt: null,
        message: 'ok',
        source: (body as { source?: string }).source ?? 'text',
      };
    },
  ),
}));

vi.mock('../orchestrator/orchestrator.client.js', () => ({
  interpretUtterance: interpretUtteranceMock,
}));

function makeSession(slug: string, workSessionId: string) {
  return {
    id: workSessionId,
    projectSlug: slug,
    title: 'Sessão 1',
    agentProvider: 'cursor' as const,
    providerSessionId: null as string | null,
    cursorAgentId: null as string | null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function makeDeps() {
  const project = {
    id: '1',
    name: 'dev-assistent',
    slug: 'dev-assistent',
    speakableAlias: 'dev assistente',
    localPath: null,
    agentProvider: null as 'cursor' | 'stub' | null,
    providerSessionId: null as string | null,
    cursorAgentId: null,
    methodologyId: 'auto',
    currentStageId: 'mvp',
    stageHistory: [] as { stageId: string; enteredAt: string; approvedBy: 'user' }[],
    createdAt: new Date().toISOString(),
  };
  const outro = {
    ...project,
    id: '2',
    name: 'outro-projeto',
    slug: 'outro-projeto',
    speakableAlias: 'outro projeto',
  };
  const sessionsById: Record<string, ReturnType<typeof makeSession>> = {
    'ws-1': makeSession('dev-assistent', 'ws-1'),
    'ws-outro': makeSession('outro-projeto', 'ws-outro'),
  };
  return {
    projectsService: {
      list: vi.fn(async () => [project, outro]),
      getBySlug: vi.fn(async (slug: string) => {
        if (slug === 'outro-projeto') return outro;
        if (slug === 'dev-assistent') return project;
        return null;
      }),
      setCursorAgentId: vi.fn(async () => project),
      setProviderSessionId: vi.fn(async () => project),
      resolveExecutionPath: vi.fn(async (item: { localPath?: string | null }) => {
        if (!item.localPath) throw new Error('Pasta local inválida');
        return item.localPath;
      }),
    },
    sessionService: {
      getActiveProjectSlug: vi.fn(async () => null),
      getModelSelection: vi.fn(async () => null),
      getAgentProvider: vi.fn(async () => null),
      getRouting: vi.fn(async () => ({ mode: 'manual', preference: 'balanced' })),
      setModelSelection: vi.fn(async (selection: unknown) => ({
        activeProjectSlug: null,
        activeWorkSessionId: null,
        modelSelection: selection,
        modelSelectionByProvider: null,
        agentProvider: null,
        active: true,
        ttlMinutes: 45,
        updatedAt: new Date().toISOString(),
        expiresAt: null,
        activeBranch: null,
      })),
      setAgentProvider: vi.fn(async (provider: unknown) => ({
        activeProjectSlug: null,
        activeWorkSessionId: null,
        modelSelection: null,
        modelSelectionByProvider: null,
        agentProvider: provider,
        active: true,
        ttlMinutes: 45,
        updatedAt: new Date().toISOString(),
        expiresAt: null,
        activeBranch: null,
      })),
      touchProject: vi.fn(async (slug: string, workSessionId?: string) => ({
        activeProjectSlug: slug,
        activeWorkSessionId: workSessionId ?? 'ws-1',
        modelSelection: null,
        agentProvider: null,
        active: true,
        ttlMinutes: 45,
        updatedAt: new Date().toISOString(),
        expiresAt: null,
      })),
    },
    workSessionsService: {
      ensureActiveForProject: vi.fn(async (slug: string) =>
        makeSession(slug, slug === 'outro-projeto' ? 'ws-outro' : 'ws-1'),
      ),
      list: vi.fn(async (slug?: string) =>
        Object.values(sessionsById).filter((item) =>
          slug ? item.projectSlug === slug : true,
        ),
      ),
      create: vi.fn(async (dto: { projectSlug: string }) => {
        const id = `ws-new-${dto.projectSlug}`;
        const created = makeSession(dto.projectSlug, id);
        sessionsById[id] = created;
        return created;
      }),
      getById: vi.fn(async (id: string) => {
        const found = sessionsById[id];
        if (!found) throw new Error(`session ${id} not found`);
        return found;
      }),
      setCursorAgentId: vi.fn(async (id: string, agentId: string) => ({
        ...sessionsById[id],
        cursorAgentId: agentId,
        providerSessionId: agentId,
      })),
      setProviderSession: vi.fn(
        async (id: string, agentId: string | null, provider?: string) => ({
          ...sessionsById[id],
          agentProvider: provider ?? sessionsById[id]?.agentProvider ?? 'cursor',
          cursorAgentId: agentId,
          providerSessionId: agentId,
        }),
      ),
    },
    settingsService: {
      get: vi.fn(async () => ({
        requireHighImpactConfirmation: true,
        nativeDecisionPopup: true,
        recordDecisionAudit: true,
        telemetryConsent: 'unset' as const,
        telemetryEnabled: false,
        updatedAt: null,
      })),
      update: vi.fn(async (patch: Record<string, unknown>) => ({
        requireHighImpactConfirmation: true,
        nativeDecisionPopup: true,
        recordDecisionAudit: true,
        telemetryConsent: 'unset' as const,
        telemetryEnabled: false,
        updatedAt: new Date().toISOString(),
        ...patch,
      })),
    },
  };
}

describe('OrdersService', () => {
  afterEach(async () => {
    await rm(ordersFile, { force: true });
    vi.clearAllMocks();
  });

  it('T7: high impact needs confirmation then confirm advances to stub', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'voice',
    });
    expect(created.status).toBe('needs_confirmation');
    expect(created.highImpact).toBe(true);
    expect(created.executionState).toBe('waiting_confirmation');
    expect(created.risk).toBe('high');
    expect(created.reason).toBeTruthy();
    expect(created.interpretedAction).toBe('commit e push');
    expect(created.alternatives.length).toBeGreaterThan(0);

    const confirmed = await service.confirm(created.id);
    expect(confirmed.status).toBe('accepted_stub');
    expect(confirmed.executionState).toBe('processing');
  });

  it('confirm with selectedAlternative overrides action', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    expect(created.status).toBe('needs_confirmation');

    const confirmed = await service.confirm(created.id, {
      selectedAlternative: 'review',
    });
    expect(confirmed.intent).toBe('review');
    expect(confirmed.interpretedAction).toBe('review');
    expect(confirmed.decisionAudit).toEqual(
      expect.objectContaining({
        action: 'confirm',
        interpretedAction: 'review',
        reason: 'Alternativa escolhida: review',
      }),
    );
  });

  it('uses explicit projectSlug for interpret when session global is empty', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'revise o layout da ask',
      projectSlug: 'outro-projeto',
      workSessionId: 'ws-outro',
    });

    expect(interpretUtteranceMock).toHaveBeenCalledWith(
      expect.objectContaining({ activeProjectSlug: 'outro-projeto' }),
    );
    expect(sessionService.getActiveProjectSlug).not.toHaveBeenCalled();
    expect(created.projectSlug).toBe('outro-projeto');
    expect(created.workSessionId).toBe('ws-outro');
  });

  it('drops mismatched workSessionId and resolves another for the project', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'revise o layout',
      projectSlug: 'outro-projeto',
      workSessionId: 'ws-1', // pertence a outro projeto
    });

    expect(created.projectSlug).toBe('outro-projeto');
    expect(created.workSessionId).toBe('ws-outro');
    expect(workSessionsService.list).toHaveBeenCalledWith('outro-projeto');
  });

  it('filters list by workSessionId', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const a = await service.create({
      utterance: 'revise o projeto dev-assistent',
      workSessionId: 'ws-1',
    });
    const listed = await service.list({ workSessionId: 'ws-1' });
    expect(listed.some((item) => item.id === a.id)).toBe(true);
    expect(listed.every((item) => item.workSessionId === 'ws-1')).toBe(true);
  });

  it('B2: confirm on accepted_stub returns conflict', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'revise o projeto dev-assistent',
    });
    expect(created.status).toBe('accepted_stub');

    await expect(service.confirm(created.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('retry reenvia solicitação rejeitado como novo order', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    expect(created.status).toBe('needs_confirmation');
    const rejected = await service.reject(created.id);
    expect(rejected.status).toBe('rejected');

    const again = await service.retry(rejected.id);
    expect(again.id).not.toBe(rejected.id);
    expect(again.utterance).toBe(rejected.utterance);
    expect(again.status).toBe('needs_confirmation');
    expect(again.executionState).toBe('retrying');
    expect(again.retriedFromOrderId).toBe(rejected.id);

    // Idempotente: segundo retry do mesmo pai devolve o filho ativo.
    const same = await service.retry(rejected.id);
    expect(same.id).toBe(again.id);

    await expect(service.retry(again.id)).rejects.toThrow(/Só é possível/);
  });

  it('retry de passo do plano herda buildStepRef e entra no orderIds', async () => {
    const { BuildStore } = await import('../build/build.store.js');
    const buildStore = new BuildStore();
    const goalId = 'goal-retry-1';
    const stepId = 'step-retry-1';
    await buildStore.update(() => [
      {
        id: goalId,
        projectSlug: 'dev-assistent',
        workSessionId: null,
        utterance: 'app',
        source: 'text',
        title: 'app',
        status: 'active',
        planSummary: 'plano',
        plannerId: 'test',
        recipeId: null,
        steps: [
          {
            id: stepId,
            index: 1,
            title: 'Passo 1',
            instruction: 'faça o passo',
            effectSummary: 'efeito',
            limitsSummary: null,
            capability: 'docs',
            highImpact: false,
            status: 'failed',
            orderIds: [],
            milestoneIds: [],
          },
        ],
        milestones: [],
        planConfirmedAt: new Date().toISOString(),
        cancelledAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const failed = await service.create(
      { utterance: 'Passo 1 do plano — faça o passo', source: 'text' },
      {
        buildStepRef: { goalId, stepId },
        interpretation: {
          projectSlug: 'dev-assistent',
          intent: 'implement',
          interpretedAction: 'implement',
          confidence: 1,
          risk: 'low',
          reason: 'passo',
          alternatives: [],
          highImpact: false,
          status: 'error',
          confirmationPrompt: null,
          message: 'falhou no teste',
          source: 'text',
          interpretationErrorCode: null,
        },
      },
    );
    expect(failed.buildStepRef).toEqual({ goalId, stepId });

    // Marca como failed (status error do create já é terminal em alguns fluxos).
    const terminal =
      failed.status === 'error' || failed.status === 'failed'
        ? failed
        : await service.cancel(failed.id);

    await buildStore.update((goals) => {
      const g = goals.find((item) => item.id === goalId)!;
      g.steps[0].orderIds = [terminal.id];
      return goals;
    });

    const again = await service.retry(terminal.id);
    expect(again.id).not.toBe(terminal.id);
    expect(again.buildStepRef).toEqual({ goalId, stepId });
    expect(again.retriedFromOrderId).toBe(terminal.id);

    const goals = await buildStore.readAll();
    const step = goals.find((g) => g.id === goalId)?.steps[0];
    expect(step?.orderIds).toContain(terminal.id);
    expect(step?.orderIds).toContain(again.id);
    expect(step?.orderIds.at(-1)).toBe(again.id);
  });

  it('lists needs_confirmation for session resume', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    await service.create({
      utterance: 'revise o projeto dev-assistent',
      source: 'text',
    });

    const pending = await service.list({ status: 'needs_confirmation' });
    expect(pending.length).toBeGreaterThanOrEqual(1);
    expect(pending.every((item) => item.status === 'needs_confirmation')).toBe(
      true,
    );
  });

  it('persists decisionAudit on confirm and reject', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'voice',
    });
    expect(created.status).toBe('needs_confirmation');
    expect(created.decisionAudit).toBeNull();

    const confirmed = await service.confirm(created.id);
    expect(confirmed.decisionAudit).toEqual(
      expect.objectContaining({
        action: 'confirm',
        actor: 'desk-user',
        projectSlug: 'dev-assistent',
        risk: 'high',
      }),
    );
    expect(confirmed.decisionAudit?.decidedAt).toBeTruthy();

    const pending = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    const rejected = await service.reject(pending.id);
    expect(rejected.status).toBe('rejected');
    expect(rejected.decisionAudit).toEqual(
      expect.objectContaining({
        action: 'reject',
        actor: 'desk-user',
        risk: 'high',
      }),
    );
  });


  it('skips confirmation when setting disabled', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    settingsService.get.mockResolvedValue({
      requireHighImpactConfirmation: false,
      nativeDecisionPopup: true,
      recordDecisionAudit: true,
      telemetryConsent: 'unset',
      telemetryEnabled: false,
      updatedAt: null,
    });
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    expect(created.status).not.toBe('needs_confirmation');
    expect(created.confirmationPrompt).toBeNull();
  });

  it('setting disabled dispenses unknown_intent as question', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    settingsService.get.mockResolvedValue({
      requireHighImpactConfirmation: false,
      nativeDecisionPopup: true,
      recordDecisionAudit: true,
      telemetryConsent: 'unset',
      telemetryEnabled: false,
      updatedAt: null,
    });
    interpretUtteranceMock.mockResolvedValueOnce({
      projectSlug: 'dev-assistent',
      intent: 'unknown',
      interpretedAction: 'unknown',
      confidence: 0.4,
      risk: 'medium',
      reason: 'Ação não reconhecida',
      alternatives: [],
      highImpact: false,
      status: 'needs_confirmation',
      confirmationPrompt: 'Entendi o projeto, mas não a ação.',
      message: null,
      source: 'text',
      interpretationErrorCode: 'unknown_intent',
    });
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'faz aquilo no dev-assistent',
      source: 'text',
    });
    expect(created.status).not.toBe('needs_confirmation');
    expect(created.intent).toBe('question');
    expect(created.confirmationPrompt).toBeNull();
  });

  it('setting disabled skips methodology stage gate', async () => {
    const { projectsService, sessionService, workSessionsService, settingsService } =
      makeDeps();
    settingsService.get.mockResolvedValue({
      requireHighImpactConfirmation: false,
      nativeDecisionPopup: true,
      recordDecisionAudit: true,
      telemetryConsent: 'unset',
      telemetryEnabled: false,
      updatedAt: null,
    });
    projectsService.getBySlug.mockResolvedValue({
      id: 'p1',
      name: 'Dev Assistent',
      slug: 'dev-assistent',
      aliases: [],
      localPath: 'C:/tmp/dev',
      methodologyId: 'auto',
      currentStageId: 'idea',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    interpretUtteranceMock.mockResolvedValueOnce({
      projectSlug: 'dev-assistent',
      intent: 'implement',
      interpretedAction: 'implement',
      confidence: 0.9,
      risk: 'low',
      reason: null,
      alternatives: [],
      highImpact: false,
      status: 'accepted_stub',
      confirmationPrompt: null,
      message: null,
      source: 'text',
      interpretationErrorCode: null,
    });
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
      settingsService as never,
    );

    const created = await service.create({
      utterance: 'Ficou bom desse jeito',
      source: 'text',
      projectSlug: 'dev-assistent',
    });
    expect(created.status).not.toBe('needs_confirmation');
    expect(created.interpretationErrorCode).toBeNull();
  });


});
