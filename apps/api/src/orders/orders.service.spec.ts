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

describe('OrdersService', () => {
  afterEach(async () => {
    await rm(ordersFile, { force: true });
    vi.clearAllMocks();
  });

  it('T7: high impact needs confirmation then confirm advances to stub', async () => {
    const projectsService = {
      list: vi.fn(async () => [
        {
          id: '1',
          name: 'dev-assistent',
          slug: 'dev-assistent',
          speakableAlias: 'dev assistente',
          createdAt: new Date().toISOString(),
        },
      ]),
    };
    const service = new OrdersService(projectsService as never);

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
    const projectsService = {
      list: vi.fn(async () => [
        {
          id: '1',
          name: 'dev-assistent',
          slug: 'dev-assistent',
          speakableAlias: 'dev assistente',
          createdAt: new Date().toISOString(),
        },
      ]),
    };
    const service = new OrdersService(projectsService as never);

    const created = await service.create({
      utterance: 'revise o projeto dev-assistent',
    });
    expect(created.status).toBe('accepted_stub');

    await expect(service.confirm(created.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
