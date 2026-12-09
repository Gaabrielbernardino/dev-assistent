import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type TelemetryConsent,
} from './settings.types.js';

function dataFilePath(): string {
  return path.join(resolveDataDir(), 'settings.json');
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asTelemetryConsent(value: unknown): TelemetryConsent {
  if (value === 'accepted' || value === 'declined' || value === 'unset') {
    return value;
  }
  return DEFAULT_APP_SETTINGS.telemetryConsent;
}

export class SettingsStore {
  async read(): Promise<AppSettings> {
    try {
      const raw = await readFile(dataFilePath(), 'utf8');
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
        updatedAt:
          typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return { ...DEFAULT_APP_SETTINGS };
      throw error;
    }
  }

  async write(settings: AppSettings): Promise<void> {
    await mkdir(resolveDataDir(), { recursive: true });
    await writeFile(dataFilePath(), JSON.stringify(settings, null, 2), 'utf8');
  }
}
