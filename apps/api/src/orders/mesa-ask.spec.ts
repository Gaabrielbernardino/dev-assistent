import {
  formatAskAnswers,
  parseMesaAsk,
  stripMesaAskBlock,
} from './mesa-ask.js';

describe('parseMesaAsk', () => {
  it('lê bloco :::mesa-ask com perguntas e recommended', () => {
    const summary = [
      'Preciso alinhar o escopo.',
      ':::mesa-ask',
      JSON.stringify({
        kind: 'questions',
        title: 'Escopo do MVP',
        items: [
          {
            id: 'audience',
            prompt: 'Quem é o usuário principal?',
            options: [
              { id: 'solo', label: 'Só você', recommended: true },
              { id: 'team', label: 'Time pequeno' },
            ],
          },
        ],
      }),
      ':::',
    ].join('\n');

    const ask = parseMesaAsk(summary);
    expect(ask?.kind).toBe('questions');
    expect(ask?.title).toBe('Escopo do MVP');
    expect(ask?.items[0]?.options?.[0]?.recommended).toBe(true);
  });

  it('monta gate sem items explícitos', () => {
    const summary = [
      ':::mesa-ask',
      JSON.stringify({
        kind: 'gate',
        title: 'Portão Conceito',
        summary: 'Brief aprovado?',
        checklist: ['Problema claro', 'Usuário definido'],
      }),
      ':::',
    ].join('\n');

    const ask = parseMesaAsk(summary);
    expect(ask?.kind).toBe('gate');
    expect(ask?.checklist).toEqual(['Problema claro', 'Usuário definido']);
    expect(ask?.items[0]?.options?.some((o) => o.recommended)).toBe(true);
  });

  it('infere pergunta solta curta', () => {
    const ask = parseMesaAsk(
      'Antes de seguir, qual stack você prefere?\n1. Next.js\n2. Vite',
    );
    expect(ask?.kind).toBe('questions');
    expect(ask?.items.length).toBeGreaterThan(0);
  });

  it('não inventa Ask quando o agente pede resposta sem pergunta concreta', () => {
    expect(
      parseMesaAsk(
        'Preciso que você confirme para eu continuar a etapa. Responda quando puder.',
      ),
    ).toBeNull();
  });

  it('ignora bloco mesa-ask com prompts vazios ou placeholder', () => {
    const empty = [
      ':::mesa-ask',
      JSON.stringify({
        kind: 'questions',
        title: 'Perguntas',
        items: [
          { id: 'q1', prompt: '' },
          { id: 'q2', prompt: '?' },
          {
            id: 'q3',
            prompt:
              'O agente pediu sua resposta para continuar esta etapa. O que você decide?',
          },
        ],
      }),
      ':::',
    ].join('\n');
    expect(parseMesaAsk(empty)).toBeNull();
  });

  it('ignora relatório longo sem bloco', () => {
    const wall = `${'x'.repeat(3000)}?`;
    expect(parseMesaAsk(wall)).toBeNull();
  });

  it('strip remove o bloco', () => {
    const text = 'Resumo útil\n:::mesa-ask\n{"kind":"gate","title":"t"}\n:::';
    expect(stripMesaAskBlock(text)).toBe('Resumo útil');
  });

  it('formatAskAnswers lista respostas e preserva contexto', () => {
    const text = formatAskAnswers({
      ask: {
        kind: 'definitions',
        title: 'Definições',
        summary: 'Etapa Conceito — alinhar nome.',
        items: [{ id: 'name', prompt: 'Nome do produto?', allowCustom: true }],
      },
      answers: [{ itemId: 'name', value: 'Mesa' }],
    });
    expect(text).toContain('Contexto da pergunta original:');
    expect(text).toContain('Etapa Conceito — alinhar nome.');
    expect(text).toContain('Nome do produto? → Mesa');
    expect(text).toContain(':::mesa-ask');
  });
});
