import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STALL_ABORT_MS,
  resolveStallAbortMs,
  shouldAbortForStall,
  stallAbortMessage,
} from './stall-watchdog.js';

describe('stall-watchdog', () => {
  it('usa 90s por padrão', () => {
    expect(resolveStallAbortMs(undefined)).toBe(DEFAULT_STALL_ABORT_MS);
    expect(resolveStallAbortMs('')).toBe(DEFAULT_STALL_ABORT_MS);
    expect(resolveStallAbortMs('abc')).toBe(DEFAULT_STALL_ABORT_MS);
  });

  it('aceita override >= 30s', () => {
    expect(resolveStallAbortMs('120000')).toBe(120_000);
    expect(resolveStallAbortMs('10000')).toBe(DEFAULT_STALL_ABORT_MS);
  });

  it('detecta silêncio além do limite', () => {
    const start = 1_000_000;
    expect(shouldAbortForStall(start, start + 89_999, 90_000)).toBe(false);
    expect(shouldAbortForStall(start, start + 90_000, 90_000)).toBe(true);
  });

  it('explica o abort em português', () => {
    const msg = stallAbortMessage(90_000);
    expect(msg).toContain('90s');
    expect(msg).toContain('edit');
  });
});
