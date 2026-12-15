import { describe, expect, it } from 'vitest';
import { parseMethodologyUtterance } from './methodology-ask.js';

describe('parseMethodologyUtterance', () => {
  it('reconhece import de skill local', () => {
    expect(parseMethodologyUtterance('Usa a skill builder-brief neste projeto')).toEqual({
      kind: 'import_skill',
      source: 'local',
      ref: 'builder-brief',
    });
  });

  it('reconhece import por URL do GitHub', () => {
    expect(
      parseMethodologyUtterance(
        'Importa a skill https://github.com/Gaabrielbernardino/builder-brief',
      ),
    ).toEqual({
      kind: 'import_skill',
      source: 'github',
      ref: 'https://github.com/Gaabrielbernardino/builder-brief',
    });
  });

  it('reconhece criar etapas próprias', () => {
    expect(parseMethodologyUtterance('Quero criar minhas próprias etapas')).toEqual({
      kind: 'create_custom',
      label: 'Meu método',
    });
  });

  it('reconhece voltar ao Auto', () => {
    expect(parseMethodologyUtterance('Volta pro Auto')).toEqual({ kind: 'use_auto' });
  });

  it('pede escolha quando a skill não veio na solicitação', () => {
    expect(parseMethodologyUtterance('Quero usar uma skill')).toEqual({
      kind: 'prompt_choice',
    });
    expect(parseMethodologyUtterance('Usar a skill')).toEqual({
      kind: 'prompt_choice',
    });
  });

  it('reconhece continuar com Auto', () => {
    expect(parseMethodologyUtterance('Continuar com o Auto')).toEqual({
      kind: 'use_auto',
    });
  });

  it('aceita URL do GitHub sozinha como resposta', () => {
    expect(
      parseMethodologyUtterance(
        'https://github.com/Gaabrielbernardino/builder-brief',
      ),
    ).toEqual({
      kind: 'import_skill',
      source: 'github',
      ref: 'https://github.com/Gaabrielbernardino/builder-brief',
    });
  });
});
