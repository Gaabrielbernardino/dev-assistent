import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ORPHANED_RUN_MESSAGE,
  OrdersService,
} from './orders.service.js';

function makeDeps() {
  return {
    projectsService: {
      list: async () => [],
      getBySlug: async () => {
        throw new Error('unused');
      },
    },
    sessionService: {
      getActiveProjectSlug: async () => null,
      getModelSelection: async () => null,
      getAgentProvider: async () => null,
      touchProject: async () => ({}),
    },
    workSessionsService: {
      ensureActiveForProject: async () => ({ id: 'ws-1' }),
      list: async () => [],
      getById: async () => ({ id: 'ws-1' }),
      setProviderSession: async () => ({}),
    },
    settingsService: {
      get: async () => ({
        requireHighImpactConfirmation: true,
        nativeDecisionPopup: true,
        recordDecisionAudit: true,
        updatedAt: null,
      }),
    },
  };
}

describe('OrdersService.reclaimOrphanedRuns', () => {
  let tempDir: string;
  let prevDataDir: string | undefined;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'da-orphan-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = tempDir;
    await mkdir(tempDir, { recursive: true });
    await writeFile(
      path.join(tempDir, 'orders.json'),
      JSON.stringify(
        [
          {
            id: 'orphan-1',
            utterance: 'teste órfão',
            source: 'text',
            projectSlug: 'dev-assistent',
            intent: 'unknown',
            confidence: 0.4,
            highImpact: false,
            status: 'running',
            confirmationPrompt: null,
            message: 'Executando…',
            agentSummary: null,
            followUps: [],
            agentProgress: {
              phase: 'Rodando comando',
              detail: 'bash',
              toolName: 'Bash',
              lastEventAt: new Date().toISOString(),
              eventCount: 1,
            },
            agentUsage: null,
            executionStartedAt: new Date().toISOString(),
            agentProvider: 'claude-code',
            agentRunId: null,
            agentId: null,
            workSessionId: 'ws-1',
            undoBaseline: null,
            attachments: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'done-1',
            utterance: 'já ok',
            source: 'text',
            projectSlug: 'dev-assistent',
            intent: 'review',
            confidence: 0.9,
            highImpact: false,
            status: 'done',
            confirmationPrompt: null,
            message: 'ok',
            agentSummary: 'ok',
            followUps: [],
            agentProgress: null,
            agentUsage: null,
            executionStartedAt: null,
            agentProvider: 'claude-code',
            agentRunId: null,
            agentId: null,
            workSessionId: 'ws-1',
            undoBaseline: null,
            attachments: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
        null,
        2,
      ),
      'utf8',
    );
  });

  afterEach(async () => {
    if (prevDataDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
    else process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    await rm(tempDir, { recursive: true, force: true });
  });

  it('marca running órfãos como failed no boot', async () => {
    const deps = makeDeps();
    const service = new OrdersService(deps.projectsService as never, deps.sessionService as never, deps.workSessionsService as never, deps.settingsService as never);

    const count = await service.reclaimOrphanedRuns();
    expect(count).toBe(1);

    const orphan = await service.getById('orphan-1');
    expect(orphan.status).toBe('failed');
    expect(orphan.message).toBe(ORPHANED_RUN_MESSAGE);
    expect(orphan.agentProgress).toBeNull();
    expect(orphan.errorClass).toBe('transient');
    expect(orphan.errorNextStep).toMatch(/Tentar de novo/i);

    const done = await service.getById('done-1');
    expect(done.status).toBe('done');
  });
});
