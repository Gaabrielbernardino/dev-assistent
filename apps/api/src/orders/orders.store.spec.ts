import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Testa o parser via reimplementação espelhada (função não exportada).
function parseOrdersJson(raw: string): unknown[] {
  try {
    const parsed = JSON.parse(raw) as unknown[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    for (let i = raw.length - 1; i >= 0; i -= 1) {
      if (raw[i] !== ']') continue;
      try {
        const parsed = JSON.parse(raw.slice(0, i + 1)) as unknown[];
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // continua
      }
    }
    throw new Error('orders.json inválido');
  }
}

describe('parseOrdersJson recovery', () => {
  it('recupera array com ] extra no fim', () => {
    const raw = '[{"id":"a"}]\n\n]\n';
    expect(parseOrdersJson(raw)).toEqual([{ id: 'a' }]);
  });

  it('recupera truncamento tipo ]}\\n]', () => {
    const raw = '[{"id":"a"}]}\n]';
    expect(parseOrdersJson(raw)).toEqual([{ id: 'a' }]);
  });

  it('lê orders.json atual do repo se existir', () => {
    const file = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../data/orders.json',
    );
    try {
      const raw = readFileSync(file, 'utf8');
      const parsed = parseOrdersJson(raw);
      expect(Array.isArray(parsed)).toBe(true);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return;
      throw error;
    }
  });
});
