export type TelemetryConsent = 'unset' | 'accepted' | 'declined';

export type AppSettings = {
  /** Gate de confirmação para alto impacto (commit/push/delete/…). Default: true. */
  requireHighImpactConfirmation: boolean;
  /** Popup nativo always-on-top no desktop. Default: true. */
  nativeDecisionPopup: boolean;
  /** Gravar decisionAudit em confirm/reject. Default: true. */
  recordDecisionAudit: boolean;
  /**
   * Consentimento de telemetria opcional.
   * Default: unset — sem coleta até escolha explícita (opt-in).
   */
  telemetryConsent: TelemetryConsent;
  /**
   * Coleta opcional ativa. Só true se telemetryConsent === 'accepted'.
   * Default: false.
   */
  telemetryEnabled: boolean;
  updatedAt: string | null;
};

export type UpdateAppSettingsDto = Partial<
  Pick<
    AppSettings,
    | 'requireHighImpactConfirmation'
    | 'nativeDecisionPopup'
    | 'recordDecisionAudit'
    | 'telemetryConsent'
    | 'telemetryEnabled'
  >
>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  requireHighImpactConfirmation: true,
  nativeDecisionPopup: true,
  recordDecisionAudit: true,
  telemetryConsent: 'unset',
  telemetryEnabled: false,
  updatedAt: null,
};
