import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_TEXT_MAX,
  appendAssistantDelta,
  mergeAssistantText,
} from './assistant-text.js';

describe('assistant-text', () => {
  it('merge: estende snapshot cumulativo', () => {
    expect(mergeAssistantText('Olá', 'Olá mundo')).toBe('Olá mundo');
    expect(mergeAssistantText('Olá mundo', 'Olá')).toBe('Olá mundo');
  });

  it('merge: concatena segmentos distintos', () => {
    expect(mergeAssistantText('A', 'B')).toBe('A\n\nB');
  });

  it('append: deltas reais', () => {
    expect(appendAssistantDelta(null, 'He')).toBe('He');
    expect(appendAssistantDelta('He', 'llo')).toBe('Hello');
  });

  it('respeita teto', () => {
    const big = 'x'.repeat(ASSISTANT_TEXT_MAX + 50);
    const merged = mergeAssistantText(null, big);
    expect(merged?.length).toBe(ASSISTANT_TEXT_MAX);
  });
});
