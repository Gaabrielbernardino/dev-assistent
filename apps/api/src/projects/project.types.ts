import type { AgentBackendId } from '../agent/backend.js';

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
};
