import { Injectable } from '@nestjs/common';
import { SettingsStore } from './settings.store.js';
import type { AppSettings, UpdateAppSettingsDto } from './settings.types.js';

@Injectable()
export class SettingsService {
  private readonly store = new SettingsStore();

  get(): Promise<AppSettings> {
    return this.store.read();
  }

  async update(patch: UpdateAppSettingsDto): Promise<AppSettings> {
    const current = await this.store.read();
    const next: AppSettings = {
      requireHighImpactConfirmation:
        typeof patch.requireHighImpactConfirmation === 'boolean'
          ? patch.requireHighImpactConfirmation
          : current.requireHighImpactConfirmation,
      nativeDecisionPopup:
        typeof patch.nativeDecisionPopup === 'boolean'
          ? patch.nativeDecisionPopup
          : current.nativeDecisionPopup,
      recordDecisionAudit:
        typeof patch.recordDecisionAudit === 'boolean'
          ? patch.recordDecisionAudit
          : current.recordDecisionAudit,
      updatedAt: new Date().toISOString(),
    };
    await this.store.write(next);
    return next;
  }
}
