import { describe, expect, it } from 'vitest';
import { FORCE_EXIT_AFTER_KILL_MS, killProcessTree } from './kill-process-tree.js';

describe('killProcessTree', () => {
  it('exporta grace period de force-exit', () => {
    expect(FORCE_EXIT_AFTER_KILL_MS).toBeGreaterThanOrEqual(5_000);
  });

  it('ignora pid inválido sem lançar', () => {
    expect(() => killProcessTree(undefined)).not.toThrow();
    expect(() => killProcessTree(0)).not.toThrow();
    expect(() => killProcessTree(-1)).not.toThrow();
  });

  it('aceita pid inexistente (best-effort)', () => {
    // PID improvável: não deve derrubar o processo de teste.
    expect(() => killProcessTree(2_147_483_646, 'SIGTERM')).not.toThrow();
  });
});
