import { describe, expect, it } from 'vitest';
import { trailBranchName, trailWorktreeDirName } from './worktree.util.js';

describe('trailBranchName', () => {
  it('prefixa da/ e slugifica', () => {
    expect(trailBranchName('Meter API calls')).toBe('da/meter-api-calls');
  });

  it('remove acentos', () => {
    expect(trailBranchName('Configuração')).toBe('da/configuracao');
  });

  it('fallback worker', () => {
    expect(trailBranchName('!!!')).toBe('da/worker');
  });

  it('limita tamanho do slug', () => {
    const long = 'a'.repeat(80);
    expect(trailBranchName(long).length).toBeLessThanOrEqual(3 + 40);
  });
});

describe('trailWorktreeDirName', () => {
  it('remove prefixo da/', () => {
    expect(trailWorktreeDirName('da/meter-api')).toBe('meter-api');
  });
});
