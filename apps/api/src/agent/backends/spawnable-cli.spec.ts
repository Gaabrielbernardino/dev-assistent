import { describe, expect, it } from 'vitest';
import { preferWindowsExecutable } from './spawnable-cli.js';

describe('spawnable-cli', () => {
  it('prefere .cmd ao shim sem extensão', () => {
    expect(
      preferWindowsExecutable([
        'C:\\npm\\codex',
        'C:\\npm\\codex.cmd',
      ]),
    ).toBe('C:\\npm\\codex.cmd');
  });

  it('aceita .exe', () => {
    expect(
      preferWindowsExecutable(['C:\\bin\\agy.exe']),
    ).toBe('C:\\bin\\agy.exe');
  });
});
