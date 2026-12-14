import { Test } from '@nestjs/testing';
import { mkdtemp, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { BuildService } from '../build/build.service.js';
import { BuildStore } from '../build/build.store.js';
import { MethodologyService } from '../build/methodology.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { atomicWriteFile, JsonFileStore } from './json-file.store.js';

describe('JsonFileStore & atomicWriteFile', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'json-file-store-'));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('returns default value on ENOENT and persists round-trip updates', async () => {
    const store = new JsonFileStore<number[]>({
      filename: 'items.json',
      defaultValue: () => [],
      resolveDir: () => tmpDir,
    });

    expect(await store.read()).toEqual([]);
    await store.write([1, 2]);
    expect(await store.read()).toEqual([1, 2]);
    await store.update((items) => [...items, 3]);
    expect(await store.read()).toEqual([1, 2, 3]);
  });

  it('serializes concurrent updates across separate store instances for the same path', async () => {
    const storeA = new JsonFileStore<number[]>({
      filename: 'shared.json',
      defaultValue: () => [],
      resolveDir: () => tmpDir,
    });
    const storeB = new JsonFileStore<number[]>({
      filename: 'shared.json',
      defaultValue: () => [],
      resolveDir: () => tmpDir,
    });

    await Promise.all(
      Array.from({ length: 12 }, (_, idx) => {
        const target = idx % 2 === 0 ? storeA : storeB;
        return target.update(async (items) => {
          await new Promise((r) => setTimeout(r, 2));
          return [...items, idx];
        });
      }),
    );

    const final = await storeA.read();
    expect(final).toHaveLength(12);
    expect([...final].sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
  });

  it('replaces existing file via rename without unlinking target first and retries transient locks', async () => {
    const target = path.join(tmpDir, 'atomic.json');
    await writeFile(target, '{"v":1}\n', 'utf8');

    let attempts = 0;
    const unlinkSpy = vi.fn(unlink);
    const flakyRename: typeof rename = async (src, dest) => {
      attempts += 1;
      if (attempts <= 2) {
        const err = new Error('transient lock') as NodeJS.ErrnoException;
        err.code = 'EPERM';
        throw err;
      }
      await rename(src, dest);
    };

    await atomicWriteFile(target, '{"v":2}\n', {
      rename: flakyRename,
      unlink: unlinkSpy,
      retryDelaysMs: [1, 1, 1],
    });

    expect(attempts).toBe(3);
    expect(unlinkSpy).not.toHaveBeenCalled();
    expect(await readFile(target, 'utf8')).toBe('{"v":2}\n');
    expect(await readdir(tmpDir)).toEqual(['atomic.json']);
  });

  it('cleans up temp file and preserves original file when rename fails permanently', async () => {
    const target = path.join(tmpDir, 'keep.json');
    await writeFile(target, '{"safe":true}\n', 'utf8');

    const failingRename: typeof rename = async () => {
      const err = new Error('locked forever') as NodeJS.ErrnoException;
      err.code = 'EBUSY';
      throw err;
    };

    await expect(
      atomicWriteFile(target, '{"safe":false}\n', {
        rename: failingRename,
        retryDelaysMs: [1],
      }),
    ).rejects.toThrow('locked forever');

    expect(await readFile(target, 'utf8')).toBe('{"safe":true}\n');
    expect(await readdir(tmpDir)).toEqual(['keep.json']);
  });

  it('injects the exact same BuildStore singleton across BuildService, MethodologyService, and OrdersService', async () => {
    const prevDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = tmpDir;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    try {
      const buildStore = moduleRef.get(BuildStore);
      const buildService = moduleRef.get(BuildService);
      const methodologyService = moduleRef.get(MethodologyService);
      const ordersService = moduleRef.get(OrdersService);

      expect((buildService as unknown as { store: BuildStore }).store).toBe(
        buildStore,
      );
      expect(
        (methodologyService as unknown as { goals: BuildStore }).goals,
      ).toBe(buildStore);
      expect(
        (ordersService as unknown as { buildStore: BuildStore }).buildStore,
      ).toBe(buildStore);
    } finally {
      await moduleRef.close();
      if (prevDir === undefined) delete process.env.DEV_ASSISTENT_DATA_DIR;
      else process.env.DEV_ASSISTENT_DATA_DIR = prevDir;
    }
  });
});
