import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { BuildGoal } from './build.types.js';

function parseBuildGoals(raw: string): BuildGoal[] {
  const parsed = JSON.parse(raw) as BuildGoal[];
  return Array.isArray(parsed) ? parsed : [];
}

@Injectable()
export class BuildStore {
  private readonly file: JsonFileStore<BuildGoal[]>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<BuildGoal[]>({
      filename: 'build-goals.json',
      defaultValue: () => [],
      parse: parseBuildGoals,
    });
  }

  readAll(): Promise<BuildGoal[]> {
    return this.file.read();
  }

  writeAll(goals: BuildGoal[]): Promise<void> {
    return this.file.write(goals);
  }

  update(
    mutator: (goals: BuildGoal[]) => BuildGoal[] | Promise<BuildGoal[]>,
  ): Promise<BuildGoal[]> {
    return this.file.update(mutator);
  }
}
