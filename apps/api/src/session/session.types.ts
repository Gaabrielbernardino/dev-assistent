export type DeskSession = {
  activeProjectSlug: string | null;
  /** Aba de trabalho (sessão Cursor) ativa neste projeto. */
  activeWorkSessionId: string | null;
  updatedAt: string | null;
};

export type DeskSessionView = DeskSession & {
  expiresAt: string | null;
  ttlMinutes: number;
  active: boolean;
  /** Branch git do projeto ativo (localPath), se disponível. */
  activeBranch: string | null;
};
