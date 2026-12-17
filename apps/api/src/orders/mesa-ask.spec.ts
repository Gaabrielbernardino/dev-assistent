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

  it('não vira Ask com lista numerada de relatório sem pergunta', () => {
    expect(
      parseMesaAsk(
        'Já pronto: runner.\nO que falta\n1. Testes.\n2. Autenticação.\n3. Porta.',
      ),
    ).toBeNull();
  });

  it('ignora relatório longo sem bloco', () => {
    const wall = `${'x'.repeat(3000)}?`;
    expect(parseMesaAsk(wall)).toBeNull();
  });

  it('ignora pergunta retórica no meio do relatório', () => {
    expect(
      parseMesaAsk(
        'Por que isso falhava antes?\nO runner não liberava o contador.\nCorrigi e o fluxo está estável.',
      ),
    ).toBeNull();
  });

  it('ignora pergunta dentro de código, citação ou título', () => {
    expect(
      parseMesaAsk('Resumo.\n```\nVocê quer continuar com isso?\n```'),
    ).toBeNull();
    expect(
      parseMesaAsk('Resumo.\n> Você quer continuar com isso?\nFeito.'),
    ).toBeNull();
    expect(parseMesaAsk('Resumo.\n## E agora o que fazer?\nFeito.')).toBeNull();
  });

  it('ignora pergunta curta sem conteúdo', () => {
    expect(parseMesaAsk('Terminei a etapa.\nOk?')).toBeNull();
  });

  it('não trata item de lista de relatório com "?" como pergunta', () => {
    expect(
      parseMesaAsk(
        'O que falta:\n1. Testes do controller.\n2. Decidir se precisa de token?',
      ),
    ).toBeNull();
  });

  it('pergunta solta no fim vira opções quando seguida de lista', () => {
    const ask = parseMesaAsk(
      'Etapa quase pronta.\nQual stack você prefere?\n- Next.js\n- Vite',
    );
    expect(ask?.items).toHaveLength(1);
    expect(ask?.items[0]?.options?.map((o) => o.label)).toEqual([
      'Next.js',
      'Vite',
    ]);
    expect(ask?.summary).toBe('Etapa quase pronta.');
  });

  it('"avançar" fora da pergunta não vira gate', () => {
    const ask = parseMesaAsk(
      'Vou avançar para a próxima etapa depois.\nQual nome você quer para o produto?',
    );
    expect(ask?.kind).toBe('questions');
  });

  it('gate solto ganha opções de aprovação', () => {
    const ask = parseMesaAsk('Brief pronto.\nPosso avançar para a próxima etapa?');
    expect(ask?.kind).toBe('gate');
    expect(ask?.items[0]?.options?.some((o) => o.recommended)).toBe(true);
  });

  it('ignora bloco mesa-ask citado dentro de cerca de código', () => {
    const text = [
      'O formato é:',
      '```',
      ':::mesa-ask',
      '{"kind":"questions","items":[{"id":"a","prompt":"Qual stack você prefere?"}]}',
      ':::',
      '```',
    ].join('\n');
    expect(parseMesaAsk(text)).toBeNull();
    expect(stripMesaAskBlock(text)).toBe(text);
  });

  it('desduplica ids de perguntas e opções', () => {
    const ask = parseMesaAsk(
      [
        ':::mesa-ask',
        JSON.stringify({
          kind: 'questions',
          items: [
            {
              id: 'q',
              prompt: 'Primeira pergunta?',
              options: [
                { id: 'a', label: 'A', recommended: true },
                { id: 'a', label: 'B', recommended: true },
              ],
            },
            { id: 'q', prompt: 'Segunda pergunta?' },
          ],
        }),
        ':::',
      ].join('\n'),
    );
    expect(new Set(ask?.items.map((i) => i.id)).size).toBe(2);
    const options = ask?.items[0]?.options ?? [];
    expect(new Set(options.map((o) => o.id)).size).toBe(options.length);
    expect(options.filter((o) => o.recommended)).toHaveLength(1);
  });

  it('aceita JSON embrulhado em ```json dentro do bloco', () => {
    const ask = parseMesaAsk(
      ':::mesa-ask\n```json\n{"kind":"questions","items":[{"prompt":"Qual nome você quer?"}]}\n```\n:::',
    );
    expect(ask?.items).toHaveLength(1);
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
