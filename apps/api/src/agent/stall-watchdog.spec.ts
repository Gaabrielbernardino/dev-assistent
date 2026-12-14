import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLI_MAX_RUN_MS,
  DEFAULT_CLI_STALL_ABORT_MS,
  DEFAULT_STALL_ABORT_MS,
  cliMaxRunAbortMessage,
  cliPermissionStallMessage,
  cliStallAbortMessage,
  resolveCliMaxRunMs,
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
    expect(msg).toMatch(/interrompida|reenvie/i);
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

  it('CLI max-run: 45 min por padrão, off com 0', () => {
    expect(resolveCliMaxRunMs(undefined)).toBe(DEFAULT_CLI_MAX_RUN_MS);
    expect(resolveCliMaxRunMs('0')).toBe(0);
    expect(resolveCliMaxRunMs('off')).toBe(0);
    expect(resolveCliMaxRunMs('30000')).toBe(DEFAULT_CLI_MAX_RUN_MS);
    expect(resolveCliMaxRunMs('3600000')).toBe(3_600_000);
  });

  it('CLI max-run message é acionável', () => {
    expect(cliMaxRunAbortMessage(45 * 60_000, 'Claude Code')).toContain('45');
    expect(cliMaxRunAbortMessage(45 * 60_000, 'Claude Code')).toContain(
      'Claude Code',
    );
  });
});
