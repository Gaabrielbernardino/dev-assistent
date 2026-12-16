import { describe, expect, it } from 'vitest';
import type { ChangedFile } from './git-changes.js';
import {
  DIFF_HIGH_IMPACT_MAX_FILES,
  DIFF_HIGH_IMPACT_MAX_LINES,
  assessDiffImpact,
  highImpactSourceFromIntent,
  isSensitivePath,
} from './diff-impact.js';

function file(
  path: string,
  additions = 10,
  deletions = 0,
): ChangedFile {
  return {
    path,
    oldPath: null,
    status: 'modified',
    additions,
    deletions,
  };
}

describe('assessDiffImpact', () => {
  it('ignores small safe diffs', () => {
    const result = assessDiffImpact([file('src/ui/Button.tsx', 20, 5)]);
    expect(result.highImpact).toBe(false);
    expect(result.fileCount).toBe(1);
    expect(result.lineCount).toBe(25);
  });

  it('flags too many files', () => {
    const files = Array.from({ length: DIFF_HIGH_IMPACT_MAX_FILES + 1 }, (_, i) =>
      file(`src/f${i}.ts`, 1, 0),
    );
    const result = assessDiffImpact(files);
    expect(result.highImpact).toBe(true);
    expect(result.reasons.some((r) => r.includes('arquivos'))).toBe(true);
    expect(result.confirmationPrompt).toMatch(/manter/i);
  });

  it('flags too many lines', () => {
    const result = assessDiffImpact([
      file('src/big.ts', DIFF_HIGH_IMPACT_MAX_LINES + 1, 0),
    ]);
    expect(result.highImpact).toBe(true);
    expect(result.reasons.some((r) => r.includes('linhas'))).toBe(true);
  });

  it('flags sensitive paths alone', () => {
    const result = assessDiffImpact([file('.env', 2, 0)]);
    expect(result.highImpact).toBe(true);
    expect(result.sensitivePaths).toEqual(['.env']);
  });
});

describe('isSensitivePath', () => {
  it('matches env secrets and workflows', () => {
    expect(isSensitivePath('.env.local')).toBe(true);
    expect(isSensitivePath('apps/api/secrets/token.pem')).toBe(true);
    expect(isSensitivePath('.github/workflows/ci.yml')).toBe(true);
    expect(isSensitivePath('src/Button.tsx')).toBe(false);
  });
});

describe('highImpactSourceFromIntent', () => {
  it('maps operation intents and utterance fallbacks', () => {
    expect(highImpactSourceFromIntent('commit', true)).toBe('operation');
    expect(highImpactSourceFromIntent('deploy', true)).toBe('operation');
    expect(highImpactSourceFromIntent('implement', true)).toBe('utterance');
    expect(highImpactSourceFromIntent('implement', false)).toBeNull();
  });
});
