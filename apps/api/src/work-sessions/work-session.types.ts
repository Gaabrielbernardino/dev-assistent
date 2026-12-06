export type WorkSession = {
  id: string;
  projectSlug: string;
  title: string;
  /** Sessão Cursor (Agent.create/resume) desta aba. */
  cursorAgentId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateWorkSessionDto = {
  projectSlug: string;
  title?: string;
};
