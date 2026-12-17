import { useCallback, useEffect, useState } from "react";
import { getSettings, updateSettings, type AppSettings } from "@/lib/api";

/** Configurações do app + consentimento de telemetria. */
export function useAppSettings(onError: (message: string) => void) {
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [appSettingsLoaded, setAppSettingsLoaded] = useState(false);
  const [telemetryBusy, setTelemetryBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getSettings()
      .then((next) => {
        if (!cancelled) setAppSettings(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setAppSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveTelemetryConsent = useCallback(
    async (accepted: boolean) => {
      setTelemetryBusy(true);
      try {
        const next = await updateSettings({
          telemetryConsent: accepted ? "accepted" : "declined",
          telemetryEnabled: accepted,
        });
        setAppSettings(next);
      } catch (err) {
        onError(
          err instanceof Error ? err.message : "Falha ao salvar privacidade",
        );
      } finally {
        setTelemetryBusy(false);
      }
    },
    [onError],
  );

  return {
    appSettings,
    appSettingsLoaded,
    telemetryBusy,
    saveTelemetryConsent,
  };
}
