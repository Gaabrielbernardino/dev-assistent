import { describe, expect, it } from 'vitest';
import {
  buildAgentPrompt,
  buildCliPromptBundle,
  resolveBin,
} from './cli-process.js';
import { LANGUAGE_INSTRUCTION } from '../prompt-layers.js';

describe('cli-process helpers', () => {
  it('prompt fino CLI: não reinjeta política/skills/MCP mesmo se vierem no input', () => {
    const prompt = buildAgentPrompt({
      utterance: 'melhorar auth',
      intent: 'implement',
      projectName: 'demo',
      localPath: '/tmp/demo',
      sessionContextSummary: '- Solicitação: x\n  fez y',
      projectPolicy: '### AGENTS.md\nSem push forçado.',
      skillsBlock: '### skill:demo\nFaça X.',
      mcpsBlock: '- mage (url)',
      priorSummaries: ['Failover: contexto parcial'],
    });
    expect(prompt).toContain('## System');
    expect(prompt).not.toContain('## Política do projeto');
    expect(prompt).not.toContain('Sem push forçado');
    expect(prompt).not.toContain('## Skills (sob demanda)');
    expect(prompt).not.toContain('## MCPs (sob demanda)');
    expect(prompt).not.toContain('skill:demo');
    expect(prompt).toContain('## Contexto da sessão');
    expect(prompt).toContain('## Solicitação do usuário');
    expect(prompt).toContain('demo');
    expect(prompt).toContain('implement');
    expect(prompt).toContain('melhorar auth');
    expect(prompt).toContain('fez y');
    expect(prompt).toContain('## Contexto adicional (failover)');
    expect(prompt).toContain('Failover: contexto parcial');
    expect(prompt).toContain('verdade do trabalho está no repositório');
    expect(prompt).toContain('git commit use sempre -m');
    expect(prompt).toContain('```followups');
    expect(prompt).toContain('Não faça git commit, git push');
    expect(prompt).toMatch(/loops longos de espera|localhost/i);
    expect(prompt).toMatch(/descoberta nativa do CLI/i);
  });

  it('com append: harness sai do -p e vai em appendSystemPrompt', () => {
    const bundle = buildCliPromptBundle(
      {
        utterance: 'melhorar auth',
        intent: 'implement',
        projectName: 'demo',
        localPath: '/tmp/demo',
        sessionContextSummary: '- Solicitação: x\n  fez y',
        projectPolicy: '### AGENTS.md\nnão deve aparecer',
      },
      { supportsAppendSystemPrompt: true },
    );
    expect(bundle.prompt).not.toContain('## System');
    expect(bundle.prompt).not.toContain('não deve aparecer');
    expect(bundle.prompt).toContain('## Solicitação do usuário');
    expect(bundle.prompt).toContain('melhorar auth');
    expect(bundle.prompt).toContain('## Contexto da sessão');
    expect(bundle.appendSystemPrompt).toBeTruthy();
    expect(bundle.appendSystemPrompt).toContain('Você é o agente');
    expect(bundle.appendSystemPrompt).toContain(LANGUAGE_INSTRUCTION);
    expect(bundle.appendSystemPrompt).toContain('git commit use sempre -m');
    expect(bundle.appendSystemPrompt).toContain('```followups');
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

  it('question: harness light sem follow-ups nem anti wait-loop', () => {
    const bundle = buildCliPromptBundle(
      {
        utterance: 'qual o name no package.json?',
        intent: 'question',
        projectName: 'demo',
        localPath: '/tmp/demo',
      },
      { supportsAppendSystemPrompt: true },
    );
    const harness = bundle.appendSystemPrompt ?? '';
    expect(harness).toMatch(/responda direto/i);
    expect(harness).not.toContain('```followups');
    expect(harness).not.toMatch(/loops longos de espera/i);
    expect(harness).not.toMatch(/git commit use sempre -m/i);
    expect(harness).toContain('Não faça git commit, git push');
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
    expect(prompt).toContain(LANGUAGE_INSTRUCTION);
    expect(prompt).not.toContain('Não faça git commit, git push');
    // argv inteiro: um string só — spawn(shell:false) preserva; shell:true no Win quebra
    expect(prompt.split(/\s+/).includes('é')).toBe(true);
  });

  it('inclui a mensagem de commit confirmada no prompt', () => {
    const prompt = buildAgentPrompt({
      utterance: 'commita as alterações',
      intent: 'commit',
      projectName: 'demo',
      localPath: '/tmp/demo',
      commitMessage: 'feat: login',
    });
    expect(prompt).toContain('Mensagem de commit confirmada: “feat: login”');
  });
});
