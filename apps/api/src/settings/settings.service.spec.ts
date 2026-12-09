import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SettingsService } from './settings.service.js';

describe('SettingsService', () => {
  let tempDir: string;
  let prevDataDir: string | undefined;

  afterEach(async () => {
    if (prevDataDir === undefined) {
      delete process.env.DEV_ASSISTENT_DATA_DIR;
    } else {
      process.env.DEV_ASSISTENT_DATA_DIR = prevDataDir;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it('defaults confirmations on and persists toggles', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'da-settings-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = tempDir;

    const service = new SettingsService();
    const initial = await service.get();
    expect(initial.requireHighImpactConfirmation).toBe(true);
    expect(initial.nativeDecisionPopup).toBe(true);
    expect(initial.recordDecisionAudit).toBe(true);
    expect(initial.telemetryConsent).toBe('unset');
    expect(initial.telemetryEnabled).toBe(false);

    const updated = await service.update({
      requireHighImpactConfirmation: false,
      nativeDecisionPopup: false,
    });
    expect(updated.requireHighImpactConfirmation).toBe(false);
    expect(updated.nativeDecisionPopup).toBe(false);
    expect(updated.recordDecisionAudit).toBe(true);
    expect(updated.updatedAt).toBeTruthy();

    const again = await new SettingsService().get();
    expect(again.requireHighImpactConfirmation).toBe(false);
    expect(again.nativeDecisionPopup).toBe(false);
  });

  it('enables telemetry only after explicit opt-in', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'da-settings-tel-'));
    prevDataDir = process.env.DEV_ASSISTENT_DATA_DIR;
    process.env.DEV_ASSISTENT_DATA_DIR = tempDir;

    const service = new SettingsService();
    const accepted = await service.update({ telemetryConsent: 'accepted' });
    expect(accepted.telemetryConsent).toBe('accepted');
    expect(accepted.telemetryEnabled).toBe(true);

    const declined = await service.update({ telemetryConsent: 'declined' });
    expect(declined.telemetryConsent).toBe('declined');
    expect(declined.telemetryEnabled).toBe(false);
  });
});
