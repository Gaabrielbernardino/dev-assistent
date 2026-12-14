import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { WorkSession } from './work-session.types.js';

function parseWorkSessions(raw: string): WorkSession[] {
  const parsed = JSON.parse(raw) as WorkSession[];
  return Array.isArray(parsed) ? parsed : [];
}

@Injectable()
export class WorkSessionsStore {
  private readonly file: JsonFileStore<WorkSession[]>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<WorkSession[]>({
      filename: 'work-sessions.json',
      defaultValue: () => [],
      parse: parseWorkSessions,
    });
  }

  readAll(): Promise<WorkSession[]> {
    return this.file.read();
  }

  writeAll(sessions: WorkSession[]): Promise<void> {
    return this.file.write(sessions);
  }

  update(
    mutator: (sessions: WorkSession[]) => WorkSession[] | Promise<WorkSession[]>,
  ): Promise<WorkSession[]> {
    return this.file.update(mutator);
  }
}
