import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  nextDefaultSessionTitle,
  WorkSessionsService,
} from './work-sessions.service.js';
import type { WorkSession } from './work-session.types.js';

describe('nextDefaultSessionTitle', () => {
  it('usa o maior número existente, não o length', () => {
    const existing = [
      { title: 'Sessão 1' },
      { title: 'Sessão 4' },
      { title: 'Revisão' },
    ] as WorkSession[];
    expect(nextDefaultSessionTitle(existing)).toBe('Sessão 5');
  });

  it('começa em Sessão 1 quando vazio', () => {
    expect(nextDefaultSessionTitle([])).toBe('Sessão 1');
  });
});

describe('WorkSessionsService', () => {
  let dataDir = '';
  const previousDataDir = process.env.DEV_ASSISTENT_DATA_DIR;

  const projectsService = {
    getBySlug: vi.fn(async (slug: string) =>
      slug === 'demo'
        ? {
            slug: 'demo',
            name: 'Demo',
            agentProvider: 'stub',
          }
        : null,
    ),
    setProviderSessionId: vi.fn(async () => undefined),
  };

  const sessionService = {
    touchProject: vi.fn(async () => undefined),
    getView: vi.fn(async () => ({
      active: false,
      activeProjectSlug: null,
      activeWorkSessionId: null,
    })),
  };

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'da-work-sessions-'));
    process.env.DEV_ASSISTENT_DATA_DIR = dataDir;
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, 'work-sessions.json'), '[]', 'utf8');
    projectsService.getBySlug.mockClear();
    projectsService.setProviderSessionId.mockClear();
    sessionService.touchProject.mockClear();
    sessionService.getView.mockReset();
    sessionService.getView.mockResolvedValue({
      active: false,
      activeProjectSlug: null,
      activeWorkSessionId: null,
    });
  });

  afterEach(async () => {
    if (previousDataDir === undefined) {
      delete process.env.DEV_ASSISTENT_DATA_DIR;
    } else {
      process.env.DEV_ASSISTENT_DATA_DIR = previousDataDir;
    }
    await rm(dataDir, { recursive: true, force: true });
  });

  function service() {
    return new WorkSessionsService(
      projectsService as never,
      sessionService as never,
    );
  }

  it('cria sessão, ativa no desk e lista por projeto', async () => {
    const svc = service();
    const created = await svc.create({ projectSlug: 'demo' });

    expect(created.projectSlug).toBe('demo');
    expect(created.title).toBe('Sessão 1');
    expect(sessionService.touchProject).toHaveBeenCalledWith(
      'demo',
      created.id,
    );

    const listed = await svc.list('demo');
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(created.id);
  });

  it('recusa criar para projeto inexistente', async () => {
    await expect(
      service().create({ projectSlug: 'missing' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('bloqueia remover a última sessão do projeto', async () => {
    const svc = service();
    const created = await svc.create({ projectSlug: 'demo' });

    await expect(svc.remove(created.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('ao remover a ativa, promove a sessão restante mais recente', async () => {
    const svc = service();
    const first = await svc.create({ projectSlug: 'demo', title: 'Sessão 1' });
    const second = await svc.create({
      projectSlug: 'demo',
      title: 'Sessão 2',
    });

    sessionService.getView.mockResolvedValue({
      active: true,
      activeProjectSlug: 'demo',
      activeWorkSessionId: second.id,
    });

    const result = await svc.remove(second.id);
    expect(result.ok).toBe(true);
    expect(result.activatedId).toBe(first.id);
    expect(sessionService.touchProject).toHaveBeenCalledWith('demo', first.id);
  });

  it('ensureActiveForProject reusa a ativa válida ou cria a primeira', async () => {
    const svc = service();

    const ensured = await svc.ensureActiveForProject('demo');
    expect(ensured.title).toBe('Sessão 1');

    sessionService.getView.mockResolvedValue({
      active: true,
      activeProjectSlug: 'demo',
      activeWorkSessionId: ensured.id,
    });

    const again = await svc.ensureActiveForProject('demo');
    expect(again.id).toBe(ensured.id);
  });

  it('resetContext mantém o projeto e cria sessão limpa sem provider', async () => {
    const svc = service();
    const first = await svc.create({ projectSlug: 'demo', title: 'Sessão 1' });
    await svc.setProviderSession(first.id, 'agent-old');

    sessionService.getView.mockResolvedValue({
      active: true,
      activeProjectSlug: 'demo',
      activeWorkSessionId: first.id,
    });

    const fresh = await svc.resetContext();
    expect(fresh.projectSlug).toBe('demo');
    expect(fresh.id).not.toBe(first.id);
    expect(fresh.providerSessionId).toBeNull();
    expect(fresh.title).toBe('Sessão 2');
    expect(projectsService.setProviderSessionId).toHaveBeenCalledWith(
      'demo',
      null,
    );
    expect(sessionService.touchProject).toHaveBeenCalledWith(
      'demo',
      fresh.id,
    );

    const old = await svc.getById(first.id);
    expect(old.providerSessionId).toBeNull();
  });

  it('resetContext exige projeto ativo', async () => {
    await expect(service().resetContext()).rejects.toThrow(
      /Nenhum projeto ativo/,
    );
  });

  it('serializa creates paralelos sem perder sessões', async () => {
    const svc = service();
    const created = await Promise.all([
      svc.create({ projectSlug: 'demo', title: 'A' }),
      svc.create({ projectSlug: 'demo', title: 'B' }),
      svc.create({ projectSlug: 'demo', title: 'C' }),
    ]);

    const listed = await svc.list('demo');
    expect(listed).toHaveLength(3);
    expect(new Set(created.map((item) => item.id)).size).toBe(3);
    expect(new Set(listed.map((item) => item.id)).size).toBe(3);
  });
});
