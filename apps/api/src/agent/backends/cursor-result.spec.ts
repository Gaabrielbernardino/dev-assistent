import { describe, expect, it } from 'vitest';
import {
  extractCursorSummary,
  extractCursorUsage,
  mapCursorProgressLine,
} from './cursor-result.js';

describe('cursor-result', () => {
  it('mapeia tool_call para progresso', () => {
    const line = JSON.stringify({
      type: 'tool_call',
      tool_call: {
        name: 'read',
        args: { path: 'apps/api/src/main.ts' },
      },
    });
    const progress = mapCursorProgressLine('stdout', line, null);
    expect(progress?.phase).toMatch(/Lendo/i);
    expect(progress?.detail).toContain('main.ts');
  });

  it('extrai summary do último result', () => {
    const stdout = [
      JSON.stringify({ type: 'assistant', text: 'parcial' }),
      JSON.stringify({ type: 'result', result: 'Pronto: commit feito.' }),
    ].join('\n');
    expect(extractCursorSummary(stdout, '')).toBe('Pronto: commit feito.');
  });

  it('acumula assistantText no stream', () => {
    const first = mapCursorProgressLine(
      'stdout',
      JSON.stringify({ type: 'assistant', text: 'Olá' }),
      null,
    );
    expect(first?.assistantText).toBe('Olá');
    const second = mapCursorProgressLine(
      'stdout',
      JSON.stringify({ type: 'assistant', text: 'Olá mundo' }),
      first,
    );
    expect(second?.assistantText).toBe('Olá mundo');
    const tool = mapCursorProgressLine(
      'stdout',
      JSON.stringify({
        type: 'tool_call',
        tool_call: { name: 'read', args: { path: 'a.ts' } },
      }),
      second,
    );
    expect(tool?.assistantText).toBe('Olá mundo');
  });

  it('extrai usage do stream', () => {
    const stdout = JSON.stringify({
      type: 'result',
      result: 'ok',
      usage: { input_tokens: 10, output_tokens: 20 },
    });
    expect(extractCursorUsage(stdout, '')).toMatchObject({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    });
  });
});
