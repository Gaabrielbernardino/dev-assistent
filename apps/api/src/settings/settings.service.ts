import { Injectable } from '@nestjs/common';
import { SettingsStore } from './settings.store.js';
import type {
  AppSettings,
  TelemetryConsent,
  UpdateAppSettingsDto,
} from './settings.types.js';

@Injectable()
export class SettingsService {
  private readonly store = new SettingsStore();

  get(): Promise<AppSettings> {
    return this.store.read();
  }

  async update(patch: UpdateAppSettingsDto): Promise<AppSettings> {
    const current = await this.store.read();

    let telemetryConsent: TelemetryConsent = current.telemetryConsent;
    if (
      patch.telemetryConsent === 'accepted' ||
      patch.telemetryConsent === 'declined' ||
      patch.telemetryConsent === 'unset'
    ) {
      telemetryConsent = patch.telemetryConsent;
    }

    // Opt-in estrito: só liga coleta se consentimento for accepted.
    let telemetryEnabled = current.telemetryEnabled;
    if (telemetryConsent === 'accepted') {
      telemetryEnabled =
        typeof patch.telemetryEnabled === 'boolean'
          ? patch.telemetryEnabled
          : patch.telemetryConsent === 'accepted'
            ? true
            : current.telemetryEnabled;
    } else {
      telemetryEnabled = false;
    }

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
      telemetryConsent,
      telemetryEnabled,
      updatedAt: new Date().toISOString(),
    };
    await this.store.write(next);
    return next;
  }
}
