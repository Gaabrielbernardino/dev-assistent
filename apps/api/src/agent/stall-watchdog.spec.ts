import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLI_STALL_ABORT_MS,
  DEFAULT_STALL_ABORT_MS,
  cliPermissionStallMessage,
  cliStallAbortMessage,
  resolveCliStallAbortMs,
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
    expect(shouldAbortForStall(start, start + 999_999, 0)).toBe(false);
  });

  it('explica o abort em português', () => {
    const msg = stallAbortMessage(90_000);
    expect(msg).toContain('90s');
    expect(msg).toContain('edit');
  });

  it('CLI stall: 180s por padrão, off com 0', () => {
    expect(resolveCliStallAbortMs(undefined)).toBe(DEFAULT_CLI_STALL_ABORT_MS);
    expect(resolveCliStallAbortMs('0')).toBe(0);
    expect(resolveCliStallAbortMs('off')).toBe(0);
    expect(resolveCliStallAbortMs('120000')).toBe(120_000);
  });

  it('CLI stall messages são acionáveis', () => {
    expect(cliStallAbortMessage(180_000, 'Claude Code')).toContain('180s');
    expect(cliStallAbortMessage(180_000, 'Claude Code')).toContain('Claude Code');
    expect(cliPermissionStallMessage('Claude Code')).toMatch(/aprovação|headless/i);
  });
});
