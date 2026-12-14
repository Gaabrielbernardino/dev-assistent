import { describe, expect, it } from 'vitest';
import { buildAgentPrompt, resolveBin } from './cli-process.js';

describe('cli-process helpers', () => {
  it('monta prompt em camadas e não inclui skills/MCP sem pedido', () => {
    const prompt = buildAgentPrompt({
      utterance: 'melhorar auth',
      intent: 'implement',
      projectName: 'demo',
      localPath: '/tmp/demo',
      sessionContextSummary: '- Pedido: x\n  fez y',
      projectPolicy: '### AGENTS.md\nSem push forçado.',
      priorSummaries: ['Failover: contexto parcial'],
    });
    expect(prompt).toContain('## System');
    expect(prompt).toContain('## Política do projeto');
    expect(prompt).toContain('## Contexto da sessão');
    expect(prompt).toContain('## Pedido do usuário');
    expect(prompt).toContain('demo');
    expect(prompt).toContain('implement');
    expect(prompt).toContain('melhorar auth');
    expect(prompt).toContain('fez y');
    expect(prompt).toContain('Sem push forçado');
    expect(prompt).toContain('## Contexto adicional (failover)');
    expect(prompt).toContain('Failover: contexto parcial');
    expect(prompt).toContain('verdade do trabalho está no repositório');
    expect(prompt).toContain('git commit use sempre -m');
    expect(prompt).toContain('```followups');
    expect(prompt).toContain('Não faça git commit, git push');
    expect(prompt).toMatch(/loops longos de espera|localhost/i);
    expect(prompt).not.toContain('## Skills (sob demanda)');
    expect(prompt).not.toContain('## MCPs (sob demanda)');
  });

  it('inclui skills/MCP só quando os blocos sob demanda vêm preenchidos', () => {
    const prompt = buildAgentPrompt({
      utterance: 'usa a skill demo',
      intent: 'implement',
      projectName: 'demo',
      localPath: '/tmp/demo',
      skillsBlock: '### skill:demo\nFaça X.',
      mcpsBlock: '- mage (url)',
    });
    expect(prompt).toContain('## Skills (sob demanda)');
    expect(prompt).toContain('skill:demo');
    expect(prompt).toContain('## MCPs (sob demanda)');
    expect(prompt).toContain('mage');
  });

  it('inclui anexos no prompt', () => {
    const prompt = buildAgentPrompt({
      utterance: 'olhe a imagem',
      intent: 'review',
      projectName: 'demo',
      localPath: '/tmp/demo',
      attachments: [
        {
          id: 'a1',
          name: 'tela.png',
          mimeType: 'image/png',
          size: 12,
          path: 'C:\\data\\tela.png',
        },
      ],
    });
    expect(prompt).toContain('Anexos do usuário');
    expect(prompt).toContain('tela.png');
    expect(prompt).toContain('C:\\data\\tela.png');
  });

  it('resolveBin usa env e fallback', () => {
    const key = 'DEV_ASSISTENT_TEST_BIN';
    process.env[key] = 'my-agy';
    expect(resolveBin([key], 'agy')).toBe('my-agy');
    delete process.env[key];
    expect(resolveBin([key], 'agy')).toBe('agy');
  });

  it('prompt com acentos permanece um único bloco (não deve ser fatiado)', () => {
    const prompt = buildAgentPrompt({
      utterance: 'Commita as últimas alterações',
      intent: 'commit',
      projectName: 'dev-assistent',
      localPath: 'C:\\tmp\\demo',
    });
    expect(prompt).toContain('Você é o agente');
    expect(prompt).toContain('últimas');
    expect(prompt).not.toContain('Não faça git commit, git push');
    // argv inteiro: um string só — spawn(shell:false) preserva; shell:true no Win quebra
    expect(prompt.split(/\s+/).includes('é')).toBe(true);
  });
});
