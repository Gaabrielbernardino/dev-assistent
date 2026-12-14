import { Injectable, Optional } from '@nestjs/common';
import { SettingsStore } from './settings.store.js';
import type {
  AppSettings,
  TelemetryConsent,
  UpdateAppSettingsDto,
} from './settings.types.js';

@Injectable()
export class SettingsService {
  constructor(
    @Optional() private readonly store: SettingsStore = new SettingsStore(),
  ) {}

  get(): Promise<AppSettings> {
    return this.store.read();
  }

  async update(patch: UpdateAppSettingsDto): Promise<AppSettings> {
    return this.store.update((current) => {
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

      return {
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
    });
  }
}
