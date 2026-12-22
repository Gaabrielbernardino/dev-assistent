import { describe, expect, it } from 'vitest';
import {
  agentLimitsInstruction,
  describeOrderEffect,
  detectGitLimitViolation,
} from './effect-summary.js';

const base = {
  status: 'accepted_stub' as const,
  utterance: '',
  projectSlug: 'loja',
  intent: 'implement',
  interpretedAction: 'implement',
  gitBranch: 'main',
  commitMessage: null,
};

describe('describeOrderEffect', () => {
  it('implementação: efeito com a solicitação e limite de git', () => {
    const effect = describeOrderEffect({
      ...base,
      utterance: 'refatora o login',
    });
    expect(effect.effectSummary).toBe('Vou alterar loja: “refatora o login”.');
    expect(effect.limitsSummary).toBe('Não vou fazer commit, push nem merge.');
  });

  it('revisão e pergunta mantêm o limite de git', () => {
    for (const intent of ['review', 'question']) {
      const effect = describeOrderEffect({
        ...base,
        intent,
        utterance: 'revise o código',
      });
      expect(effect.effectSummary).toMatch(/^Vou /);
      expect(effect.limitsSummary).toBe('Não vou fazer commit, push nem merge.');
    }
  });

  it('commit: branch e mensagem, sem push', () => {
    const effect = describeOrderEffect({
      ...base,
      intent: 'commit',
      utterance: 'commita as alterações',
      commitMessage: 'feat: login',
    });
    expect(effect.effectSummary).toBe(
      'Vou fazer commit em loja na branch main com a mensagem “feat: login”.',
    );
    expect(effect.limitsSummary).toBeNull();
  });

  it('commit e push: uma linha com as duas ações', () => {
    const effect = describeOrderEffect({
      ...base,
      intent: 'commit',
      utterance: 'faz commit e push',
      commitMessage: 'fix: x',
    });
    expect(effect.effectSummary).toBe(
      'Vou fazer commit com a mensagem “fix: x” e push em loja na branch main.',
    );
    expect(effect.limitsSummary).toBeNull();
  });

  it('force push vai pelo agente e avisa que reescreve histórico, sem prometer limites', () => {
    const effect = describeOrderEffect({
      ...base,
      intent: 'push',
      utterance: 'faz force push',
    });
    expect(effect.effectSummary).toMatch(/force push em loja na branch main/);
    expect(effect.effectSummary).toMatch(/reescreve o histórico/);
    expect(effect.limitsSummary).toBeNull();
  });

  it('push comum não vira force push', () => {
    const effect = describeOrderEffect({
      ...base,
      intent: 'push',
      utterance: 'sobe as mudanças',
    });
    expect(effect.effectSummary).toBe(
      'Vou fazer push de loja na branch main para o remoto.',
    );
  });

  it('git status e npm install seguem o efeito da intenção, sem atalho local', () => {
    const gitStatus = describeOrderEffect({
      ...base,
      intent: 'review',
      utterance: 'git status',
    });
    expect(gitStatus.effectSummary).toMatch(/revisar/);
    expect(gitStatus.limitsSummary).toBe('Não vou fazer commit, push nem merge.');

    const install = describeOrderEffect({
      ...base,
      intent: 'implement',
      utterance: 'npm install lodash',
    });
    expect(install.effectSummary).toBe('Vou alterar loja: “npm install lodash”.');
  });

  it('sem projeto: nada roda', () => {
    const effect = describeOrderEffect({
      ...base,
      status: 'needs_confirmation',
      projectSlug: null,
    });
    expect(effect.effectSummary).toBe('Nada roda até você escolher o projeto.');
    expect(effect.limitsSummary).toBeNull();
  });

  it('ação indefinida: nada roda', () => {
    const effect = describeOrderEffect({
      ...base,
      status: 'needs_confirmation',
      intent: 'unknown',
    });
    expect(effect.effectSummary).toBe('Nada roda até você dizer qual ação quer.');
  });

  it('ação indefinida já aceita/rodando não diz que nada roda', () => {
    for (const status of ['accepted_stub', 'running'] as const) {
      const effect = describeOrderEffect({
        ...base,
        status,
        intent: 'unknown',
        utterance: 'Verifique as ultimas implementações',
      });
      expect(effect.effectSummary).toBe(
        'Vou executar em loja: “Verifique as ultimas implementações”.',
      );
      expect(effect.limitsSummary).toBe('Não vou fazer commit, push nem merge.');
    }
  });

  it('erro não tem tradutor', () => {
    const effect = describeOrderEffect({ ...base, status: 'error' });
    expect(effect).toEqual({ effectSummary: null, limitsSummary: null });
  });

  it('solicitação longo é encurtado', () => {
    const effect = describeOrderEffect({
      ...base,
      utterance: 'a'.repeat(200),
    });
    expect(effect.effectSummary!.length).toBeLessThan(110);
    expect(effect.effectSummary).toContain('…');
  });
});

describe('detectGitLimitViolation', () => {
  it('HEAD mudou em solicitação sem permissão de git', () => {
    expect(
      detectGitLimitViolation({
        intent: 'implement',
        headBefore: 'a',
        headAfter: 'b',
      }),
    ).toBe(true);
  });

  it('HEAD igual, intenção de git ou repo sem HEAD não acusam', () => {
    expect(
      detectGitLimitViolation({ intent: 'implement', headBefore: 'a', headAfter: 'a' }),
    ).toBe(false);
    expect(
      detectGitLimitViolation({ intent: 'commit', headBefore: 'a', headAfter: 'b' }),
    ).toBe(false);
    expect(
      detectGitLimitViolation({ intent: 'review', headBefore: null, headAfter: 'b' }),
    ).toBe(false);
  });
});

describe('withMessage via commit', () => {
  it('apara espaços da mensagem de commit', () => {
    const effect = describeOrderEffect({
      ...base,
      intent: 'commit',
      utterance: 'commita',
      commitMessage: '  feat: x  ',
    });
    expect(effect.effectSummary).toContain('“feat: x”');
  });
});

describe('agentLimitsInstruction', () => {
  it('instrui o agente nas intenções sem gate', () => {
    for (const intent of ['implement', 'review', 'question', 'unknown']) {
      expect(agentLimitsInstruction(intent)).toMatch(/Não faça git commit/);
    }
  });

  it('não restringe alto impacto já confirmado', () => {
    for (const intent of ['commit', 'push', 'merge', 'delete', 'deploy', null]) {
      expect(agentLimitsInstruction(intent)).toBeNull();
    }
  });
});
