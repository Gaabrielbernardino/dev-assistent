import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { Order } from './order.types.js';

export function parseOrdersJson(raw: string): Order[] {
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

@Injectable()
export class OrdersStore {
  private readonly file: JsonFileStore<Order[]>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<Order[]>({
      filename: 'orders.json',
      defaultValue: () => [],
      parse: parseOrdersJson,
    });
  }

  readAll(): Promise<Order[]> {
    return this.file.read();
  }

  writeAll(orders: Order[]): Promise<void> {
    return this.file.write(orders);
  }

  update(
    mutator: (orders: Order[]) => Order[] | Promise<Order[]>,
  ): Promise<Order[]> {
    return this.file.update(mutator);
  }
}
