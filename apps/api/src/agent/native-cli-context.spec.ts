import { describe, expect, it } from 'vitest';
import { trustsNativeProjectContext } from './native-cli-context.js';

describe('trustsNativeProjectContext', () => {
  it('marca CLIs com auto-discovery de rules/skills', () => {
    expect(trustsNativeProjectContext('claude-code')).toBe(true);
    expect(trustsNativeProjectContext('codex')).toBe(true);
    expect(trustsNativeProjectContext('antigravity')).toBe(true);
  });

  it('Cursor SDK continua com inject explícito da mesa', () => {
    expect(trustsNativeProjectContext('cursor')).toBe(false);
  });

  it('trata vazio/desconhecido como false', () => {
    expect(trustsNativeProjectContext(null)).toBe(false);
    expect(trustsNativeProjectContext(undefined)).toBe(false);
    expect(trustsNativeProjectContext('stub')).toBe(false);
  });
});
