import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { Methodology, MethodologyStage } from './build-methodology.js';

export type StoredMethodology = Methodology & {
  status: 'proposed' | 'active';
  warnings: string[];
  importedAt: string;
  updatedAt: string;
  /** Trecho curto do SKILL original (auditoria). */
  sourceExcerpt: string | null;
};

function parseMethodologies(raw: string): StoredMethodology[] {
  const parsed = JSON.parse(raw) as StoredMethodology[];
  return Array.isArray(parsed) ? parsed : [];
}

@Injectable()
export class MethodologyStore {
  private readonly file: JsonFileStore<StoredMethodology[]>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<StoredMethodology[]>({
      filename: 'methodologies.json',
      defaultValue: () => [],
      parse: parseMethodologies,
    });
  }

  readAll(): Promise<StoredMethodology[]> {
    return this.file.read();
  }

  writeAll(items: StoredMethodology[]): Promise<void> {
    return this.file.write(items);
  }

  update(
    mutator: (
      items: StoredMethodology[],
    ) => StoredMethodology[] | Promise<StoredMethodology[]>,
  ): Promise<StoredMethodology[]> {
    return this.file.update(mutator);
  }
}

export function sanitizeStages(stages: MethodologyStage[]): MethodologyStage[] {
  return stages.map((stage, i) => ({
    id: stage.id?.trim() || `stage-${i + 1}`,
    label: stage.label?.trim() || `Etapa ${i + 1}`,
    description: stage.description?.trim() || '',
    allows: Array.isArray(stage.allows) ? stage.allows : ['questions', 'docs'],
    exit: stage.exit?.trim() || 'Critério a definir',
    requiresApprovalToLeave: Boolean(stage.requiresApprovalToLeave),
    extraGates: Array.isArray(stage.extraGates) ? stage.extraGates : [],
    defaultCapability: stage.defaultCapability ?? null,
  }));
}
