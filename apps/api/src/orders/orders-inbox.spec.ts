import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { OrdersService } from './orders.service.js';

vi.mock('../agent/backends/registry.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../agent/backends/registry.js')>();
  const stub = {
    id: 'cursor' as const,
    label: 'Cursor',
    supportsModels: true,
    run: vi.fn(async () => ({
      ok: true,
      summary: 'ok',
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
    summary: 'undo',
    recoveryRef: 'refs/x',
  })),
  getCurrentBranch: vi.fn(async () => 'main'),
  isGitRepo: vi.fn(async () => false),
}));

vi.mock('../agent/direct-git.js', () => ({
  resolveDirectGitPlan: vi.fn(() => null),
  isDirectGitWorkflow: vi.fn(
    (plan: { kind?: string } | null) => plan?.kind === 'workflow',
  ),
  proposeCommitMessage: vi.fn(async () => null),
  runDirectGit: vi.fn(async () => ({ ok: true, summary: 'ok' })),
}));

const { interpretUtteranceMock } = vi.hoisted(() => ({
  interpretUtteranceMock: vi.fn(async (body: { utterance: string }) => {
    if (/commit|push/i.test(body.utterance)) {
      return {
        projectSlug: 'dev-assistent',
        intent: 'commit',
        interpretedAction: 'commit e push',
        confidence: 0.9,
        risk: 'high' as const,
        reason: 'alto impacto',
        alternatives: ['review'],
        highImpact: true,
        status: 'needs_confirmation',
        confirmationPrompt: 'Confirma?',
        message: null,
        source: 'text',
      };
    }
    return {
      projectSlug: 'dev-assistent',
      intent: 'review',
      interpretedAction: 'review',
      confidence: 0.9,
      risk: 'low' as const,
      reason: 'ok',
      alternatives: [],
      highImpact: false,
      status: 'accepted_stub',
      confirmationPrompt: null,
      message: 'ok',
      source: 'text',
    };
  }),
}));

vi.mock('../orchestrator/orchestrator.client.js', () => ({
  interpretUtterance: interpretUtteranceMock,
}));

function makeDeps() {
  const project = {
    id: '1',
    name: 'dev-assistent',
    slug: 'dev-assistent',
    speakableAlias: 'dev',
    localPath: 'C:\\tmp\\dev-assistent',
    agentProvider: null,
    providerSessionId: null,
    cursorAgentId: null,
    createdAt: new Date().toISOString(),
  };
  return {
    projectsService: {
      list: vi.fn(async () => [project]),
      getBySlug: vi.fn(async (slug: string) =>
        slug === 'dev-assistent' ? project : null,
      ),
    },
    sessionService: {
      getActiveProjectSlug: vi.fn(async () => 'dev-assistent'),
      getModelSelection: vi.fn(async () => null),
      getAgentProvider: vi.fn(async () => null),
      getRouting: vi.fn(async () => ({ mode: 'manual', preference: 'balanced' })),
      touchProject: vi.fn(async () => ({})),
    },
    workSessionsService: {
      ensureActiveForProject: vi.fn(async () => ({
        id: 'ws-1',
        projectSlug: 'dev-assistent',
        title: 'S1',
        agentProvider: 'cursor',
        providerSessionId: null,
        cursorAgentId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      list: vi.fn(async () => [
        {
          id: 'ws-1',
          projectSlug: 'dev-assistent',
          title: 'S1',
          agentProvider: 'cursor',
          providerSessionId: null,
          cursorAgentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]),
      getById: vi.fn(async () => ({
        id: 'ws-1',
        projectSlug: 'dev-assistent',
        title: 'S1',
        agentProvider: 'cursor',
        providerSessionId: null,
        cursorAgentId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      create: vi.fn(async () => ({ id: 'ws-1', projectSlug: 'dev-assistent' })),
      setProviderSession: vi.fn(async () => ({})),
      setCursorAgentId: vi.fn(async () => ({})),
    },
    settingsService: {
      get: vi.fn(async () => ({
        requireHighImpactConfirmation: true,
        nativeDecisionPopup: true,
        recordDecisionAudit: true,
        telemetryConsent: 'unset',
        telemetryEnabled: false,
        updatedAt: null,
      })),
    },
  };
}

describe('OrdersService inbox + defer', () => {
  let tempDir: string;
  let prevDataDir: string | undefined;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'da-inbox-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = tempDir;
  });

  afterEach(async () => {
    if (prevDataDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
    else process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    await rm(tempDir, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it('inbox groups needs_confirmation by project with priority', async () => {
    const deps = makeDeps();
    const service = new OrdersService(
      deps.projectsService as never,
      deps.sessionService as never,
      deps.workSessionsService as never,
      deps.settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    expect(created.status).toBe('needs_confirmation');
    expect(created.gitBranch).toBe('main');
    expect(created.deferredUntil).toBeNull();

    const inbox = await service.inbox();
    expect(inbox.total).toBeGreaterThanOrEqual(1);
    expect(inbox.groups[0]?.projectSlug).toBe('dev-assistent');
    expect(inbox.groups[0]?.items[0]?.priority).toBeGreaterThanOrEqual(90);
  });

  it('defer postpones confirmation and returns in inbox as deferred', async () => {
    const deps = makeDeps();
    const service = new OrdersService(
      deps.projectsService as never,
      deps.sessionService as never,
      deps.workSessionsService as never,
      deps.settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    const deferred = await service.defer(created.id, {
      minutes: 30,
      reason: 'depois',
    });
    expect(deferred.status).toBe('needs_confirmation');
    expect(deferred.deferredUntil).toBeTruthy();
    expect(deferred.deferReason).toBe('depois');

    const inbox = await service.inbox();
    const item = inbox.groups
      .flatMap((g) => g.items)
      .find((i) => i.id === deferred.id);
    expect(item?.isDeferred).toBe(true);
    expect(item?.priority).toBe(10);
  });

  it('clearInbox rejects confirmations and empties the inbox', async () => {
    const deps = makeDeps();
    const service = new OrdersService(
      deps.projectsService as never,
      deps.sessionService as never,
      deps.workSessionsService as never,
      deps.settingsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'text',
    });
    expect(created.status).toBe('needs_confirmation');
    expect((await service.inbox()).total).toBeGreaterThanOrEqual(1);

    const result = await service.clearInbox();
    expect(result.cleared).toBeGreaterThanOrEqual(1);
    expect(result.rejected).toBeGreaterThanOrEqual(1);
    expect((await service.inbox()).total).toBe(0);

    const after = await service.getById(created.id);
    expect(after.status).toBe('rejected');
  });
});
