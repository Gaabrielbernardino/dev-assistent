import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  extractStagesFromMarkdown,
  parseSkillMarkdown,
} from './methodology-parse.js';

describe('extractStagesFromMarkdown', () => {
  it('prioriza headings Etapa N e ignora meta-seções', () => {
    const md = `
# Builder Brief
## Regras inegociáveis
## Memória do projeto
## Fluxo
### Etapa 0 - Concepção (sempre primeiro)
### Etapa 1 - Definição (Descrição: voz do usuário)
### Etapa 2 - Regras
### Etapa 3 - Pensamento
## As 5 lentes de discernimento
## Como a IA deve se comportar nesta skill
`;
    const result = extractStagesFromMarkdown(md, 'builder-brief');
    expect(result.stages.map((s) => s.label)).toEqual([
      'Concepção',
      'Definição',
      'Regras',
      'Pensamento',
    ]);
    expect(result.stages.some((s) => /inegoci/i.test(s.label))).toBe(false);
    expect(result.stages[0]?.exit).not.toMatch(/^Concluir/);
  });

  it('cai no checklist do fluxo quando não há Etapa N', () => {
    const md = `
## Fluxo
- [ ] 0 Concepção
- [ ] 1 Definição
- [ ] 2 Regras
`;
    const result = extractStagesFromMarkdown(md, 'builder-brief');
    expect(result.stages.map((s) => s.label)).toEqual([
      'Concepção',
      'Definição',
      'Regras',
    ]);
  });
});

describe('parseSkillMarkdown builder-brief', () => {
  it('extrai as 9 etapas da skill local', async () => {
    const skillPath = path.join(
      os.homedir(),
      '.cursor',
      'skills',
      'builder-brief',
      'SKILL.md',
    );
    let markdown: string;
    try {
      markdown = await readFile(skillPath, 'utf8');
    } catch {
      return; // skill não instalada neste ambiente
    }
    const parsed = await parseSkillMarkdown(markdown, 'builder-brief');
    expect(parsed.stages.length).toBeGreaterThanOrEqual(8);
    expect(parsed.stages[0]?.label).toMatch(/Concep/i);
    expect(parsed.stages.some((s) => /Memória|Fluxo|inegoci/i.test(s.label))).toBe(
      false,
    );
  });
});
