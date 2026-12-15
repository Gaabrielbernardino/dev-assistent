import type { Capability } from './build.types.js';

export type StageAllow =
  | 'questions'
  | 'docs'
  | 'plan'
  | 'code'
  | 'recipes'
  | 'tests'
  | 'deploy';

export type MethodologyStage = {
  id: string;
  label: string;
  description: string;
  allows: StageAllow[];
  exit: string;
  requiresApprovalToLeave: boolean;
  extraGates: string[];
  defaultCapability: Capability | null;
};

export type Methodology = {
  id: string;
  kind: 'auto' | 'skill' | 'custom';
  label: string;
  source: { type: 'builtin' | 'local' | 'github' | 'file'; ref?: string };
  stages: MethodologyStage[];
  snapshotVersion: number;
};

export type StageHistoryEntry = {
  stageId: string;
  enteredAt: string;
  approvedBy: 'user' | 'inferred_confirmed';
};

export const AUTO_METHODOLOGY: Methodology = {
  id: 'auto',
  kind: 'auto',
  label: 'Auto',
  source: { type: 'builtin' },
  snapshotVersion: 1,
  stages: [
    {
      id: 'idea',
      label: 'Ideia',
      description: 'Definir o objetivo e o plano. Ainda sem código.',
      allows: ['questions', 'docs', 'plan'],
      exit: 'Objetivo + plano confirmados',
      requiresApprovalToLeave: false,
      extraGates: [],
      defaultCapability: 'docs',
    },
    {
      id: 'mvp',
      label: 'MVP',
      description: 'Construir a primeira versão com código e receitas.',
      allows: ['questions', 'docs', 'plan', 'code', 'recipes', 'tests'],
      exit: 'Marcos do plano concluídos',
      requiresApprovalToLeave: false,
      extraGates: [],
      defaultCapability: 'code',
    },
    {
      id: 'running',
      label: 'Rodando',
      description: 'Ajustes, testes e estabilização do que já roda local.',
      allows: ['questions', 'docs', 'code', 'recipes', 'tests'],
      exit: 'App roda local com evidência',
      requiresApprovalToLeave: true,
      extraGates: [],
      defaultCapability: 'tests',
    },
    {
      id: 'shipped',
      label: 'Publicado',
      description: 'Manutenção. Deploy continua sendo alto impacto.',
      allows: ['questions', 'docs', 'code', 'tests', 'deploy'],
      exit: 'Usuário declara publicado',
      requiresApprovalToLeave: true,
      extraGates: ['checklist de produção revisado'],
      defaultCapability: 'code',
    },
  ],
};

const BY_ID = new Map<string, Methodology>([[AUTO_METHODOLOGY.id, AUTO_METHODOLOGY]]);

export function listMethodologies(): Methodology[] {
  return [...BY_ID.values()];
}

export function getMethodology(id: string): Methodology | null {
  return BY_ID.get(id.trim()) ?? null;
}

/** Registra snapshot importado/custom (não sobrescreve `auto`). */
export function registerMethodology(methodology: Methodology): void {
  if (methodology.id === 'auto') return;
  BY_ID.set(methodology.id, methodology);
}

export function unregisterMethodology(id: string): void {
  if (id === 'auto') return;
  BY_ID.delete(id);
}

export function listRegisteredIds(): string[] {
  return [...BY_ID.keys()];
}

export function getStage(
  methodologyId: string,
  stageId: string,
): MethodologyStage | null {
  const methodology = getMethodology(methodologyId);
  return methodology?.stages.find((s) => s.id === stageId) ?? null;
}

/** Repo vazio → idea; com código → mvp. */
export function inferAutoStage(repoEmpty: boolean): string {
  return repoEmpty ? 'idea' : 'mvp';
}

/**
 * Sugestão de próxima etapa (Auto). Nunca aplica sozinha.
 * Retorna null se não há sugestão clara.
 */
export function suggestNextAutoStage(input: {
  currentStageId: string;
  hasActiveGoal: boolean;
  allMilestonesDone: boolean;
}): string | null {
  const { currentStageId, hasActiveGoal, allMilestonesDone } = input;
  if (currentStageId === 'idea' && hasActiveGoal) return 'mvp';
  if (currentStageId === 'mvp' && allMilestonesDone) return 'running';
  return null;
}

export function stageAllows(stage: MethodologyStage, action: StageAllow): boolean {
  return stage.allows.includes(action);
}

/** Intent/capability → o que a etapa precisa permitir. */
export function allowForIntent(intent: string | null | undefined): StageAllow | null {
  switch (intent) {
    case 'question':
      return 'questions';
    case 'review':
      return 'docs';
    case 'implement':
      return 'code';
    case 'deploy':
      return 'deploy';
    default:
      return null;
  }
}

const ALLOW_LABEL: Record<StageAllow, string> = {
  questions: 'perguntas',
  docs: 'docs',
  plan: 'plano',
  code: 'código',
  recipes: 'receitas',
  tests: 'testes',
  deploy: 'deploy',
};

export function stageGateMessage(
  stage: MethodologyStage,
  action: StageAllow,
): string {
  const labels = stage.allows.map((a) => ALLOW_LABEL[a]).join(', ');
  return `A etapa “${stage.label}” permite: ${labels}. “${ALLOW_LABEL[action]}” pede confirmação ou avance de etapa.`;
}
