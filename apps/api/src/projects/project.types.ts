export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  createdAt: string;
};

export type CreateProjectDto = {
  name: string;
  speakableAlias: string;
  slug?: string;
};

export type UpdateProjectDto = {
  name?: string;
  speakableAlias?: string;
  slug?: string;
};
