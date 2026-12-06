export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  localPath: string | null;
  /** Sessão Cursor ativa neste projeto (Agent.resume). */
  cursorAgentId: string | null;
  createdAt: string;
};

export type CreateProjectDto = {
  name: string;
  speakableAlias: string;
  slug?: string;
  localPath?: string;
};

export type UpdateProjectDto = {
  name?: string;
  speakableAlias?: string;
  slug?: string;
  localPath?: string | null;
};
