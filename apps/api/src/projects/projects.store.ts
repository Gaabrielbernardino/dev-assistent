import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { Project } from './project.types.js';

function parseProjects(raw: string): Project[] {
  const parsed = JSON.parse(raw) as Project[];
  return Array.isArray(parsed) ? parsed : [];
}

@Injectable()
export class ProjectsStore {
  private readonly file: JsonFileStore<Project[]>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<Project[]>({
      filename: 'projects.json',
      defaultValue: () => [],
      parse: parseProjects,
    });
  }

  readAll(): Promise<Project[]> {
    return this.file.read();
  }

  writeAll(projects: Project[]): Promise<void> {
    return this.file.write(projects);
  }

  update(
    mutator: (projects: Project[]) => Project[] | Promise<Project[]>,
  ): Promise<Project[]> {
    return this.file.update(mutator);
  }
}
