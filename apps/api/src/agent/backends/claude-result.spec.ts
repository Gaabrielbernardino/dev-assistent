import { describe, expect, it } from 'vitest';
import {
  extractClaudeSummary,
  mapClaudeProgressLine,
  shortClaudePath,
} from './claude-result.js';

describe('claude-result', () => {
  it('encurta caminhos longos', () => {
    expect(
      shortClaudePath(
        'C:\\Users\\gabri\\OneDrive\\Desktop\\dev-assistent\\apps\\desktop\\desk\\src\\ask\\page.tsx',
      ),
    ).toBe('src/ask/page.tsx');
  });

  it('mapeia tool_use Read/Edit/Write com arquivo', () => {
    const read = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              name: 'Read',
              input: {
                file_path:
                  'C:/Users/gabri/OneDrive/Desktop/dev-assistent/apps/desktop/desk/src/ask/page.tsx',
              },
            },
          ],
        },
      }),
      null,
    );
    expect(read?.toolName).toBe('Read');
    expect(read?.phase).toMatch(/Lendo/i);
    expect(read?.detail).toContain('page.tsx');

    const edit = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              name: 'Edit',
              input: { file_path: 'apps/api/src/agent/backends/x.ts' },
            },
          ],
        },
      }),
      read,
    );
    expect(edit?.phase).toMatch(/Editando/i);
    expect(edit?.detail).toContain('x.ts');
  });

  it('mapeia thinking e result', () => {
    expect(
      mapClaudeProgressLine(
        'stdout',
        JSON.stringify({
          type: 'assistant',
          message: { content: [{ type: 'thinking', thinking: '...' }] },
        }),
        null,
      )?.phase,
    ).toMatch(/pensando/i);

    expect(
      mapClaudeProgressLine(
        'stdout',
        JSON.stringify({
          type: 'result',
          result: 'Pronto.',
          is_error: false,
        }),
        null,
      )?.phase,
    ).toMatch(/concluiu/i);
  });

  it('parseia File created successfully do tool_result sem JSON bruto', () => {
    const previous = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              name: 'Write',
              input: {
                file_path:
                  'C:/Users/gabri/OneDrive/Desktop/dev-assistent/apps/api/src/agent/git-changes.ts',
              },
            },
          ],
        },
      }),
      null,
    );
    const done = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'user',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_1',
              content:
                'File created successfully at: C:\\Users\\gabri\\OneDrive\\Desktop\\dev-assistent\\apps\\api\\src\\agent\\git-changes.ts (file state is current)',
            },
          ],
        },
      }),
      previous,
    );
    expect(done?.phase).toMatch(/Alterou/i);
    expect(done?.detail).toContain('git-changes.ts');
    expect(done?.detail).not.toContain('"type"');
  });

  it('extrai summary do evento result', () => {
    const stdout = [
      '{"type":"assistant","message":{"content":[{"type":"text","text":"parcial"}]}}',
      '{"type":"result","result":"Resumo final do agente.","is_error":false}',
    ].join('\n');
    expect(extractClaudeSummary(stdout, '')).toBe('Resumo final do agente.');
  });

  it('acumula assistantText ao responder', () => {
    const first = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Stack:' }] },
      }),
      null,
    );
    expect(first?.assistantText).toBe('Stack:');
    const second = mapClaudeProgressLine(
      'stdout',
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: 'Stack:\n- Next.js' }],
        },
      }),
      first,
    );
    expect(second?.assistantText).toBe('Stack:\n- Next.js');
  });
});
