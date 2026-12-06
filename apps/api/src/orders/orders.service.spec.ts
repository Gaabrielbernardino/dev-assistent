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

vi.mock('../agent/cursor-agent.runner.js', () => ({
  runCursorAgent: vi.fn(async () => ({
    ok: true,
    summary: 'Execução simulada nos testes.',
    runId: 'test-run',
  })),
  cancelCursorAgent: vi.fn(async () => false),
}));

vi.mock('../agent/git-undo.js', () => ({
  captureUndoBaseline: vi.fn(async () => 'deadbeef'),
  restoreUndoBaseline: vi.fn(async () => ({
    ok: true,
    summary: 'undo simulado',
    recoveryRef: 'refs/dev-assistent/pre-undo/test',
  })),
}));

vi.mock('../orchestrator/orchestrator.client.js', () => ({
  interpretUtterance: vi.fn(async (body: { utterance: string }) => {
    if (/commit|push/i.test(body.utterance)) {
      return {
        projectSlug: 'dev-assistent',
        intent: 'commit',
        confidence: 0.9,
        highImpact: true,
        status: 'needs_confirmation',
        confirmationPrompt: 'Confirma commit?',
        message: null,
        source: body.source ?? 'text',
      };
    }
    return {
      projectSlug: 'dev-assistent',
      intent: 'review',
      confidence: 0.9,
      highImpact: false,
      status: 'accepted_stub',
      confirmationPrompt: null,
      message: 'ok',
      source: body.source ?? 'text',
    };
  }),
}));

function makeDeps() {
  const project = {
    id: '1',
    name: 'dev-assistent',
    slug: 'dev-assistent',
    speakableAlias: 'dev assistente',
    localPath: null,
    cursorAgentId: null,
    createdAt: new Date().toISOString(),
  };
  return {
    projectsService: {
      list: vi.fn(async () => [project]),
      getBySlug: vi.fn(async () => project),
      setCursorAgentId: vi.fn(async () => project),
    },
    sessionService: {
      getActiveProjectSlug: vi.fn(async () => null),
      touchProject: vi.fn(async () => ({
        activeProjectSlug: 'dev-assistent',
        activeWorkSessionId: 'ws-1',
        active: true,
        ttlMinutes: 45,
        updatedAt: new Date().toISOString(),
        expiresAt: null,
      })),
    },
    workSessionsService: {
      ensureActiveForProject: vi.fn(async () => ({
        id: 'ws-1',
        projectSlug: 'dev-assistent',
        title: 'Sessão 1',
        cursorAgentId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      getById: vi.fn(async () => ({
        id: 'ws-1',
        projectSlug: 'dev-assistent',
        title: 'Sessão 1',
        cursorAgentId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      setCursorAgentId: vi.fn(async () => ({
        id: 'ws-1',
        projectSlug: 'dev-assistent',
        title: 'Sessão 1',
        cursorAgentId: 'agent-1',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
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
    const { projectsService, sessionService, workSessionsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
    );

    const created = await service.create({
      utterance: 'faça commit e push no projeto dev-assistent',
      source: 'voice',
    });
    expect(created.status).toBe('needs_confirmation');
    expect(created.highImpact).toBe(true);

    const confirmed = await service.confirm(created.id);
    expect(confirmed.status).toBe('accepted_stub');
  });

  it('B2: confirm on accepted_stub returns conflict', async () => {
    const { projectsService, sessionService, workSessionsService } =
      makeDeps();
    const service = new OrdersService(
      projectsService as never,
      sessionService as never,
      workSessionsService as never,
    );

    const created = await service.create({
      utterance: 'revise o projeto dev-assistent',
    });
    expect(created.status).toBe('accepted_stub');

    await expect(service.confirm(created.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
