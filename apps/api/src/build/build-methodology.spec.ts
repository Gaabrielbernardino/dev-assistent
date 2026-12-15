import { describe, expect, it } from 'vitest';
import {
  AUTO_METHODOLOGY,
  getMethodology,
  inferAutoStage,
  stageAllows,
  stageGateMessage,
  suggestNextAutoStage,
} from './build-methodology.js';

describe('Auto methodology', () => {
  it('C11: Auto é o default com 4 etapas', () => {
    const auto = getMethodology('auto');
    expect(auto?.id).toBe('auto');
    expect(auto?.stages.map((s) => s.id)).toEqual([
      'idea',
      'mvp',
      'running',
      'shipped',
    ]);
    expect(AUTO_METHODOLOGY.snapshotVersion).toBe(1);
  });

  it('infere idea para repo vazio e mvp com código', () => {
    expect(inferAutoStage(true)).toBe('idea');
    expect(inferAutoStage(false)).toBe('mvp');
  });

  it('idea não permite código; mvp permite', () => {
    const idea = AUTO_METHODOLOGY.stages[0];
    const mvp = AUTO_METHODOLOGY.stages[1];
    expect(stageAllows(idea, 'code')).toBe(false);
    expect(stageAllows(idea, 'plan')).toBe(true);
    expect(stageAllows(mvp, 'code')).toBe(true);
    expect(stageAllows(mvp, 'recipes')).toBe(true);
  });

  it('C17: sugere running quando MVP tem marcos done', () => {
    expect(
      suggestNextAutoStage({
        currentStageId: 'mvp',
        hasActiveGoal: true,
        allMilestonesDone: true,
      }),
    ).toBe('running');
    expect(
      suggestNextAutoStage({
        currentStageId: 'idea',
        hasActiveGoal: true,
        allMilestonesDone: false,
      }),
    ).toBe('mvp');
  });

  it('mensagem de gate cita a etapa', () => {
    const msg = stageGateMessage(AUTO_METHODOLOGY.stages[0], 'code');
    expect(msg).toMatch(/Ideia/);
    expect(msg).toMatch(/código/);
  });
});
