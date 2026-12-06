export type DeskSession = {
  activeProjectSlug: string | null;
  updatedAt: string | null;
};

export type DeskSessionView = DeskSession & {
  expiresAt: string | null;
  ttlMinutes: number;
  active: boolean;
};
