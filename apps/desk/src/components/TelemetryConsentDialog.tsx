import {
  TELEMETRY_COLLECTS,
  TELEMETRY_NEVER,
} from "@/lib/privacy-copy";

export interface TelemetryConsentDialogProps {
  open: boolean;
  busy?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function TelemetryConsentDialog({
  open,
  busy = false,
  onAccept,
  onDecline,
}: TelemetryConsentDialogProps) {
  if (!open) return null;

  return (
    <div className="ui-overlay fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="telemetry-consent-title"
        className="ui-dialog w-full max-w-md overflow-hidden"
      >
        <div className="border-b border-line px-4 py-3">
          <h2
            id="telemetry-consent-title"
            className="text-sm font-semibold tracking-tight text-fg"
          >
            Privacidade e telemetria
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            Por padrão não coletamos dados opcionais. Você escolhe se quer
            ajudar a melhorar o produto.
          </p>
        </div>

        <div className="space-y-3 p-4 text-sm text-fg">
          <div>
            <p className="font-medium">O que podemos coletar (se aceitar)</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-fg-muted">
              {TELEMETRY_COLLECTS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-medium">O que não coletamos</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-fg-muted">
              {TELEMETRY_NEVER.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-fg-muted">
            Dá para mudar depois em Configurações → Privacidade.
          </p>
        </div>

        <div className="ui-dialog-footer">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="ui-btn ui-btn-secondary ui-btn-sm"
          >
            {busy ? "…" : "Agora não"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="ui-btn ui-btn-primary ui-btn-sm"
          >
            {busy ? "Salvando…" : "Aceitar telemetria"}
          </button>
        </div>
      </div>
    </div>
  );
}
