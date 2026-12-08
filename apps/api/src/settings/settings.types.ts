export type AppSettings = {
  /** Gate de confirmação para alto impacto (commit/push/delete/…). Default: true. */
  requireHighImpactConfirmation: boolean;
  /** Popup nativo always-on-top no desktop. Default: true. */
  nativeDecisionPopup: boolean;
  /** Gravar decisionAudit em confirm/reject. Default: true. */
  recordDecisionAudit: boolean;
  updatedAt: string | null;
};

export type UpdateAppSettingsDto = Partial<
  Pick<
    AppSettings,
    | 'requireHighImpactConfirmation'
    | 'nativeDecisionPopup'
    | 'recordDecisionAudit'
  >
>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  requireHighImpactConfirmation: true,
  nativeDecisionPopup: true,
  recordDecisionAudit: true,
  updatedAt: null,
};
