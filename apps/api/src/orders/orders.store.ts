import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Order } from './order.types.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(moduleDir, '../../../data');
const dataFile = path.join(dataDir, 'orders.json');

export class OrdersStore {
  async readAll(): Promise<Order[]> {
    try {
      const raw = await readFile(dataFile, 'utf8');
      const parsed = JSON.parse(raw) as Order[];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async writeAll(orders: Order[]): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, JSON.stringify(orders, null, 2), 'utf8');
  }

  async update(
    mutator: (orders: Order[]) => Order[] | Promise<Order[]>,
  ): Promise<Order[]> {
    const orders = await this.readAll();
    const next = await mutator(orders);
    await this.writeAll(next);
    return next;
  }
}
