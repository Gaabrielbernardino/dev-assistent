import { useEffect, useState } from "react";
import { getSettings } from "@/lib/api";
import {
  dismissUpdateVersion,
  fetchLatestAppUpdate,
  installAppUpdate,
  subscribeUpdateProgress,
  type AppUpdateOffer,
  type AppUpdateProgress,
} from "@/lib/app-update";
import { UpdateAvailableDialog } from "./UpdateAvailableDialog";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function UpdateChecker({ enabled }: { enabled: boolean }) {
  const [offer, setOffer] = useState<AppUpdateOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AppUpdateProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!window.deskAssistant?.checkForUpdates) return;

    let cancelled = false;

    async function run() {
      try {
        for (let i = 0; i < 25; i += 1) {
          if (cancelled) return;
          try {
            const settings = await getSettings();
            if (settings.telemetryConsent !== "unset") break;
          } catch {
            break;
          }
          await sleep(400);
        }

        await sleep(800);
        if (cancelled) return;

        const next = await fetchLatestAppUpdate({ respectDismissed: true });
        if (!cancelled && next) setOffer(next);
      } catch (error) {
        console.warn("[update] checagem automática falhou", error);
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    return subscribeUpdateProgress((next) => {
      setProgress(next);
      if (next.phase === "error" && next.message) {
        setErrorMessage(next.message);
      }
    });
  }, []);

  function onLater() {
    if (busy) return;
    if (offer) dismissUpdateVersion(offer.latestVersion);
    setOffer(null);
    setProgress(null);
    setErrorMessage(null);
  }

  async function onInstall() {
    if (!offer) return;
    setBusy(true);
    setErrorMessage(null);
    setProgress({
      phase: "downloading",
      percent: 0,
      transferred: 0,
      total: 0,
    });
    try {
      await installAppUpdate(offer);
      dismissUpdateVersion(offer.latestVersion);
      // No Windows/Mac o app encerra para instalar; se voltar, limpa.
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível instalar a atualização",
      );
      setBusy(false);
    }
  }

  return (
    <UpdateAvailableDialog
      open={Boolean(offer)}
      offer={offer}
      busy={busy}
      progress={progress}
      errorMessage={errorMessage}
      onLater={onLater}
      onInstall={() => void onInstall()}
    />
  );
}
