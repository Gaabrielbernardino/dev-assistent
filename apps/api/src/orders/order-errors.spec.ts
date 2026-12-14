import { describe, expect, it } from 'vitest';
import { classifyOrderFailure } from './order-errors.js';

describe('classifyOrderFailure', () => {
  it('classifies orphan restart as transient with retry next step', () => {
    const result = classifyOrderFailure({ kind: 'orphan' });
    expect(result.errorClass).toBe('transient');
    expect(result.errorNextStep.toLowerCase()).toContain('tentar de novo');
  });

  it('classifies cli unready as permission', () => {
    const result = classifyOrderFailure({ kind: 'cli_unready' });
    expect(result.errorClass).toBe('permission');
    expect(result.errorNextStep.toLowerCase()).toMatch(/instale|configure/);
  });

  it('infers stalled from message text', () => {
    const result = classifyOrderFailure({
      message: 'Agente sem resposta — interrompido automaticamente.',
    });
    expect(result.errorClass).toBe('transient');
  });

  it('infers quota / 5-hour limit as transient', () => {
    const result = classifyOrderFailure({
      kind: 'quota',
      summary: "You've hit your 5-hour limit · resets 10pm",
    });
    expect(result.errorClass).toBe('transient');
    expect(result.errorNextStep.toLowerCase()).toMatch(/cota|agente/);

    const inferred = classifyOrderFailure({
      summary:
        "Claude Code saiu com código 1. You've hit your 5-hour limit · resets 10pm",
    });
    expect(inferred.errorClass).toBe('transient');
  });
});
