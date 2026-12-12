import { describe, expect, it } from 'vitest';
import { buildAgentPrompt, resolveBin } from './cli-process.js';

describe('cli-process helpers', () => {
  it('monta prompt com priorSummaries', () => {
    const prompt = buildAgentPrompt({
      utterance: 'melhorar auth',
      intent: 'implement',
      projectName: 'demo',
      localPath: '/tmp/demo',
      priorSummaries: ['Pedido: x\nfez y'],
    });
    expect(prompt).toContain('demo');
    expect(prompt).toContain('implement');
    expect(prompt).toContain('melhorar auth');
    expect(prompt).toContain('Pedido: x');
    expect(prompt).toContain('git commit use sempre -m');
    expect(prompt).toContain('```followups');
    expect(prompt).toContain('Não faça git commit, git push');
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
