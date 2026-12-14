import type { AgentBackendId } from '../agent/backend.js';
import type { StageHistoryEntry } from '../build/build-methodology.js';

export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  localPath: string | null;
  /** Provider preferido deste projeto (null = default global). */
  agentProvider: AgentBackendId | null;
  /** Sessão nativa do provider (espelho legado). */
  providerSessionId: string | null;
  /**
   * @deprecated Preferir `providerSessionId`.
   */
  cursorAgentId: string | null;
  /** Metodologia ativa (default `auto`). */
  methodologyId: string;
  /** Etapa atual dentro da metodologia. */
  currentStageId: string;
  stageHistory: StageHistoryEntry[];
  createdAt: string;
};

export type CreateProjectDto = {
  name: string;
  speakableAlias: string;
  slug?: string;
  localPath?: string;
};

/** Cria pasta vazia sob parentPath e cadastra o projeto. */
export type CreateBlankProjectDto = {
  name: string;
  speakableAlias?: string;
  parentPath: string;
};

/** Clona um repositório sob parentPath e cadastra o projeto. */
export type CloneProjectDto = {
  repoUrl: string;
  parentPath: string;
  name?: string;
  speakableAlias?: string;
};

export type UpdateProjectDto = {
  name?: string;
  speakableAlias?: string;
  slug?: string;
  localPath?: string | null;
  agentProvider?: AgentBackendId | null;
  methodologyId?: string;
};

export type SetProjectStageDto = {
  stageId: string;
  /** Confirma sugestão inferida (senão conta como escolha explícita). */
  fromSuggestion?: boolean;
};

/** Grava arquivo de texto no localPath do projeto (caminho relativo). */
export type WriteProjectFileDto = {
  path: string;
  content: string;
};
