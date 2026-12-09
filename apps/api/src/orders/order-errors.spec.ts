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
});
