import { describe, expect, it } from 'vitest';
import {
  extractAgySummary,
  extractAgyUsage,
  parseAgyJson,
} from './agy-result.js';

const SAMPLE = JSON.stringify({
  conversation_id: 'abc',
  status: 'SUCCESS',
  response: 'Corrigi o picker.\n\n```followups\n[{"label":"A","utterance":"B"}]\n```',
  duration_seconds: 3.8,
  num_turns: 1,
  usage: {
    input_tokens: 13103,
    output_tokens: 76,
    thinking_tokens: 74,
    cache_read_tokens: 0,
    total_tokens: 13179,
  },
});

describe('agy-result', () => {
  it('parseia JSON do agy', () => {
    const parsed = parseAgyJson(SAMPLE);
    expect(parsed?.status).toBe('SUCCESS');
    expect(parsed?.usage?.total_tokens).toBe(13179);
  });

  it('extrai summary da response', () => {
    expect(extractAgySummary(SAMPLE, '')).toContain('Corrigi o picker');
  });

  it('mapeia usage para RunTokenUsage', () => {
    const usage = extractAgyUsage(SAMPLE, '');
    expect(usage).toEqual({
      inputTokens: 13103,
      outputTokens: 76,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 13179,
      reasoningTokens: 74,
    });
  });

  it('extrai summary/usage de stream-json', () => {
    const stream = [
      '{"event":"init","conversation_id":"x"}',
      `{"event":"result","result":${SAMPLE}}`,
    ].join('\n');
    expect(extractAgySummary(stream, '')).toContain('Corrigi o picker');
    expect(extractAgyUsage(stream, '')?.totalTokens).toBe(13179);
  });
});
