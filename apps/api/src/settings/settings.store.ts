import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type TelemetryConsent,
} from './settings.types.js';

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asTelemetryConsent(value: unknown): TelemetryConsent {
  if (value === 'accepted' || value === 'declined' || value === 'unset') {
    return value;
  }
  return DEFAULT_APP_SETTINGS.telemetryConsent;
}

function parseSettings(raw: string): AppSettings {
  const parsed = JSON.parse(raw) as Partial<AppSettings>;
  const telemetryConsent = asTelemetryConsent(parsed.telemetryConsent);
  const telemetryEnabled =
    telemetryConsent === 'accepted' &&
    asBoolean(parsed.telemetryEnabled, false);
  return {
    requireHighImpactConfirmation: asBoolean(
      parsed.requireHighImpactConfirmation,
      DEFAULT_APP_SETTINGS.requireHighImpactConfirmation,
    ),
    nativeDecisionPopup: asBoolean(
      parsed.nativeDecisionPopup,
      DEFAULT_APP_SETTINGS.nativeDecisionPopup,
    ),
    recordDecisionAudit: asBoolean(
      parsed.recordDecisionAudit,
      DEFAULT_APP_SETTINGS.recordDecisionAudit,
    ),
    telemetryConsent,
    telemetryEnabled,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
  };
}

@Injectable()
export class SettingsStore {
  private readonly file: JsonFileStore<AppSettings>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<AppSettings>({
      filename: 'settings.json',
      defaultValue: () => ({ ...DEFAULT_APP_SETTINGS }),
      parse: parseSettings,
    });
  }

  read(): Promise<AppSettings> {
    return this.file.read();
  }

  write(settings: AppSettings): Promise<void> {
    return this.file.write(settings);
  }

  update(
    mutator: (settings: AppSettings) => AppSettings | Promise<AppSettings>,
  ): Promise<AppSettings> {
    return this.file.update(mutator);
  }
}
