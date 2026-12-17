import { describe, expect, it } from 'vitest';
import {
  buildCliSystemExtras,
  buildSubAgentsHint,
  resolveCliHarnessProfile,
  shouldIncludeFollowUpsHint,
} from './harness-profile.js';

describe('harness-profile', () => {
  it('follow-ups só em implement', () => {
    expect(shouldIncludeFollowUpsHint('implement')).toBe(true);
    expect(shouldIncludeFollowUpsHint('question')).toBe(false);
    expect(shouldIncludeFollowUpsHint('review')).toBe(false);
    expect(shouldIncludeFollowUpsHint('commit')).toBe(false);
    expect(shouldIncludeFollowUpsHint(null)).toBe(false);
  });

  it('question/review usam perfil light', () => {
    expect(resolveCliHarnessProfile('question')).toBe('light');
    expect(resolveCliHarnessProfile('review')).toBe('light');
    expect(resolveCliHarnessProfile('implement')).toBe('full');
    expect(resolveCliHarnessProfile('commit')).toBe('full');
  });

  it('extras light não trazem anti wait-loop nem git -m', () => {
    const light = buildCliSystemExtras({
      intent: 'question',
      utterance: 'qual o name do package.json?',
    }).join('\n');
    expect(light).toMatch(/responda direto/i);
    expect(light).not.toMatch(/loops longos de espera/i);
    expect(light).not.toMatch(/git commit use sempre -m/i);
    expect(light).not.toMatch(/login\/OAuth/i);
    expect(light).toMatch(/apps\/data/i);
  });

  it('hint de sub-agents entra nos perfis light e full, só quando informado', () => {
    const hint = buildSubAgentsHint('ord-1', 3001);
    expect(hint).toMatch(/ord-1\/sub-agents/);
    expect(hint).toMatch(/NÃO use sub-agents\/ferramentas nativas/);
    expect(hint).toMatch(/UTF-8/);
    expect(hint).toMatch(/--data-binary @/);
    for (const intent of ['question', 'review', 'implement']) {
      const withHint = buildCliSystemExtras({
        intent,
        utterance: 'x',
        subAgentsHint: hint,
      });
      expect(withHint).toContain(hint);
      const without = buildCliSystemExtras({ intent, utterance: 'x' });
      expect(without).not.toContain(hint);
    }
  });

  it('extras full mantêm headless completo', () => {
    const full = buildCliSystemExtras({
      intent: 'implement',
      utterance: 'melhorar auth',
    }).join('\n');
    expect(full).toMatch(/loops longos de espera/i);
    expect(full).toMatch(/git commit use sempre -m/i);
    expect(full).toMatch(/login\/OAuth/i);
  });
});
