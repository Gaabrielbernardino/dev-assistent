import { useEffect, useState } from "react";
import { getSettings } from "@/lib/api";
import {
  dismissUpdateVersion,
  fetchLatestAppUpdate,
  openUpdateDownload,
  type AppUpdateOffer,
} from "@/lib/app-update";
import { UpdateAvailableDialog } from "./UpdateAvailableDialog";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function UpdateChecker({ enabled }: { enabled: boolean }) {
  const [offer, setOffer] = useState<AppUpdateOffer | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function run() {
      try {
        const packaged = await window.deskAssistant?.isPackaged?.();
        if (!packaged) return;

        // Evita sobrepor o popup de telemetria na 1ª execução.
        for (let i = 0; i < 40; i += 1) {
          if (cancelled) return;
          try {
            const settings = await getSettings();
            if (settings.telemetryConsent !== "unset") break;
          } catch {
            break;
          }
          await sleep(400);
        }

        await sleep(600);
        if (cancelled) return;

        const next = await fetchLatestAppUpdate({ respectDismissed: true });
        if (!cancelled && next) setOffer(next);
      } catch {
        /* rede / API GitHub — silencioso no boot */
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  function onLater() {
    if (offer) dismissUpdateVersion(offer.latestVersion);
    setOffer(null);
  }

  async function onDownload() {
    if (!offer) return;
    setBusy(true);
    try {
      await openUpdateDownload(offer.downloadUrl);
      dismissUpdateVersion(offer.latestVersion);
      setOffer(null);
    } catch {
      try {
        await openUpdateDownload(offer.releaseUrl);
        dismissUpdateVersion(offer.latestVersion);
        setOffer(null);
      } catch {
        /* mantém o diálogo aberto */
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <UpdateAvailableDialog
      open={Boolean(offer)}
      offer={offer}
      busy={busy}
      onLater={onLater}
      onDownload={() => void onDownload()}
    />
  );
}
