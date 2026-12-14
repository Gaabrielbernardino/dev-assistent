import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_RETRY_DELAYS_MS = [15, 30, 60, 120, 240];

/** Process-wide serialization queue keyed by normalized file path. */
const pathQueues = new Map<string, Promise<unknown>>();

function normalizeLockKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function enqueueByPath<T>(filePath: string, work: () => Promise<T>): Promise<T> {
  const key = normalizeLockKey(filePath);
  const previous = pathQueues.get(key) ?? Promise.resolve();
  const run = previous.then(work, work);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  pathQueues.set(key, tail);
  void tail.finally(() => {
    if (pathQueues.get(key) === tail) {
      pathQueues.delete(key);
    }
  });
  return run;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type AtomicWriteDeps = {
  mkdir?: typeof mkdir;
  open?: typeof open;
  rename?: typeof rename;
  unlink?: typeof unlink;
  retryDelaysMs?: readonly number[];
};

/**
 * Writes `payload` to a unique temporary sibling file, flushes to disk,
 * and replaces `filePath` via `rename` without unlinking `filePath` first.
 * Retries transient Windows lock errors (EPERM/EACCES/EBUSY) and cleans up
 * the temp file if writing or renaming fails.
 */
export async function atomicWriteFile(
  filePath: string,
  payload: string,
  deps: AtomicWriteDeps = {},
): Promise<void> {
  const mkdirFn = deps.mkdir ?? mkdir;
  const openFn = deps.open ?? open;
  const renameFn = deps.rename ?? rename;
  const unlinkFn = deps.unlink ?? unlink;
  const retryDelaysMs = deps.retryDelaysMs ?? RENAME_RETRY_DELAYS_MS;

  await mkdirFn(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${randomUUID().slice(0, 8)}.tmp`;

  try {
    const handle = await openFn(tmpPath, 'w');
    try {
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    for (let attempt = 0; ; attempt += 1) {
      try {
        await renameFn(tmpPath, filePath);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        const waitMs = retryDelaysMs[attempt];
        if (!code || !RETRYABLE_RENAME_CODES.has(code) || waitMs === undefined) {
          throw error;
        }
        await delay(waitMs);
      }
    }
  } catch (error) {
    await unlinkFn(tmpPath).catch(() => undefined);
    throw error;
  }
}

export type JsonFileStoreOptions<T> = {
  /** File name relative to `resolveDir()` (e.g. `orders.json`). */
  filename: string;
  /** Default value returned when the file does not exist yet (ENOENT). */
  defaultValue: () => T;
  /** Optional custom parser/normalizer for raw UTF-8 file contents. */
  parse?: (raw: string) => T;
  /** Optional custom serializer (defaults to pretty-printed JSON + newline). */
  serialize?: (value: T) => string;
  /** Optional directory resolver (defaults to `resolveDataDir`). */
  resolveDir?: () => string;
};

export class JsonFileStore<T> {
  private readonly filename: string;
  private readonly defaultValue: () => T;
  private readonly parse: (raw: string) => T;
  private readonly serialize: (value: T) => string;
  private readonly resolveDir: () => string;

  constructor(options: JsonFileStoreOptions<T>) {
    this.filename = options.filename;
    this.defaultValue = options.defaultValue;
    this.parse = options.parse ?? ((raw) => JSON.parse(raw) as T);
    this.serialize =
      options.serialize ?? ((value) => `${JSON.stringify(value, null, 2)}\n`);
    this.resolveDir = options.resolveDir ?? resolveDataDir;
  }

  getFilePath(): string {
    return path.join(this.resolveDir(), this.filename);
  }

  async read(): Promise<T> {
    const filePath = this.getFilePath();
    return enqueueByPath(filePath, () => this.readUnlocked(filePath));
  }

  async write(value: T): Promise<void> {
    const filePath = this.getFilePath();
    return enqueueByPath(filePath, () => this.writeUnlocked(filePath, value));
  }

  async update(mutator: (current: T) => T | Promise<T>): Promise<T> {
    const filePath = this.getFilePath();
    return enqueueByPath(filePath, async () => {
      const current = await this.readUnlocked(filePath);
      const next = await mutator(current);
      await this.writeUnlocked(filePath, next);
      return next;
    });
  }

  private async readUnlocked(filePath: string): Promise<T> {
    try {
      const raw = await readFile(filePath, 'utf8');
      return this.parse(raw);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return this.defaultValue();
      }
      throw error;
    }
  }

  private async writeUnlocked(filePath: string, value: T): Promise<void> {
    await atomicWriteFile(filePath, this.serialize(value));
  }
}

@Injectable()
export class JsonFileStoreFactory {
  create<T>(options: JsonFileStoreOptions<T>): JsonFileStore<T> {
    return new JsonFileStore<T>(options);
  }
}
