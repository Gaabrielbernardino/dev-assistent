import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import type { Order } from './order.types.js';

function dataFilePath(): string {
  return path.join(resolveDataDir(), 'orders.json');
}

function parseOrdersJson(raw: string): Order[] {
  try {
    const parsed = JSON.parse(raw) as Order[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Concorrência / OneDrive às vezes deixa `]\n]` ou lixo no fim.
    // Tenta cada `]` a partir do final até achar um array válido.
    for (let i = raw.length - 1; i >= 0; i -= 1) {
      if (raw[i] !== ']') continue;
      try {
        const parsed = JSON.parse(raw.slice(0, i + 1)) as Order[];
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // continua
      }
    }
    throw new Error('orders.json inválido');
  }
}

export class OrdersStore {
  /** Serializa leituras/escritas para evitar JSON corrompido. */
  private chain: Promise<unknown> = Promise.resolve();

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async readAll(): Promise<Order[]> {
    return this.enqueue(async () => this.readAllUnlocked());
  }

  private async readAllUnlocked(): Promise<Order[]> {
    const dataFile = dataFilePath();
    try {
      const raw = await readFile(dataFile, 'utf8');
      return parseOrdersJson(raw);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async writeAll(orders: Order[]): Promise<void> {
    return this.enqueue(async () => this.writeAllUnlocked(orders));
  }

  private async writeAllUnlocked(orders: Order[]): Promise<void> {
    const dataDir = resolveDataDir();
    const dataFile = dataFilePath();
    await mkdir(dataDir, { recursive: true });
    const payload = `${JSON.stringify(orders, null, 2)}\n`;
    const tmp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, payload, 'utf8');
    try {
      // Windows: rename sobre arquivo existente falha — remove antes.
      await unlink(dataFile).catch(() => undefined);
      await rename(tmp, dataFile);
    } catch {
      await copyFile(tmp, dataFile);
      await unlink(tmp).catch(() => undefined);
    }
  }

  async update(
    mutator: (orders: Order[]) => Order[] | Promise<Order[]>,
  ): Promise<Order[]> {
    return this.enqueue(async () => {
      const orders = await this.readAllUnlocked();
      const next = await mutator(orders);
      await this.writeAllUnlocked(next);
      return next;
    });
  }
}
