import { describe, expect, it } from 'vitest';
import { extractFollowUps } from './follow-ups.js';

describe('extractFollowUps', () => {
  it('extrai bloco ```followups e limpa o resumo', () => {
    const raw = [
      '## Resumo',
      'Conclusão: faz sentido sincronizar a URL.',
      '',
      '```followups',
      JSON.stringify([
        {
          label: 'Sincronizar URL',
          utterance: 'Implemente a sincronização da URL na Ask',
          recommended: true,
        },
        {
          label: 'Só documentar',
          utterance: 'Documente a decisão de query projeto/sessão',
        },
      ]),
      '```',
    ].join('\n');

    const { summary, followUps } = extractFollowUps(raw);
    expect(summary).toContain('Conclusão');
    expect(summary).not.toContain('followups');
    expect(followUps).toEqual([
      {
        label: 'Sincronizar URL',
        utterance: 'Implemente a sincronização da URL na Ask',
        recommended: true,
      },
      {
        label: 'Só documentar',
        utterance: 'Documente a decisão de query projeto/sessão',
      },
    ]);
  });

  it('mantém só a primeira recommended:true', () => {
    const raw =
      'x\n```followups\n' +
      JSON.stringify([
        { label: 'A', utterance: 'faça A', recommended: true },
        { label: 'B', utterance: 'faça B', recommended: true },
      ]) +
      '\n```';
    const { followUps } = extractFollowUps(raw);
    expect(followUps[0]?.recommended).toBe(true);
    expect(followUps[1]?.recommended).toBeUndefined();
  });

  it('aceita marcador ---followups---', () => {
    const raw = [
      'Texto útil.',
      '---followups---',
      '[{"label":"A","utterance":"faça A"}]',
    ].join('\n');
    const { summary, followUps } = extractFollowUps(raw);
    expect(summary).toBe('Texto útil.');
    expect(followUps).toHaveLength(1);
    expect(followUps[0]?.label).toBe('A');
  });

  it('ignora JSON inválido e limita a 3 opções', () => {
    expect(extractFollowUps('só texto').followUps).toEqual([]);
    expect(extractFollowUps('```followups\n{bad}\n```').followUps).toEqual([]);

    const many = Array.from({ length: 5 }, (_, i) => ({
      label: `Opção ${i}`,
      utterance: `faça ${i}`,
    }));
    const raw = `ok\n\`\`\`followups\n${JSON.stringify(many)}\n\`\`\``;
    expect(extractFollowUps(raw).followUps).toHaveLength(3);
  });

  it('descarta itens sem label ou utterance', () => {
    const raw =
      'x\n```followups\n[{"label":"","utterance":"a"},{"label":"ok","utterance":"faça ok"}]\n```';
    expect(extractFollowUps(raw).followUps).toEqual([
      { label: 'ok', utterance: 'faça ok' },
    ]);
  });
});
