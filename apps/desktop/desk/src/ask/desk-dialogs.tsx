import { memo } from "react";
import type { Order, Project } from "@/lib/api";
import { AuthCodeDialog } from "@/components/AuthCodeDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DecisionDialog } from "@/components/DecisionDialog";
import { effectWithCommitMessage } from "@/components/EffectLine";
import { TelemetryConsentDialog } from "@/components/TelemetryConsentDialog";
import { orderNeedsCommitMessage } from "./desk-helpers";

export type DeskDialogsProps = {
  busy: boolean;
  // Telemetria
  telemetryOpen: boolean;
  telemetryBusy: boolean;
  onTelemetryConsent: (accepted: boolean) => void;
  // Decisão de alto impacto
  decisionOpen: boolean;
  order: Order | null;
  activeBranch: string | null | undefined;
  projects: Project[];
  confirmProjectSlug: string;
  confirmCommitMessage: string;
  onCommitMessageChange: (value: string) => void;
  onSelectConfirmProject: (slug: string) => void;
  onConfirm: (selectedAlternative?: string | null) => void;
  onReject: () => void;
  onDismissDecision: () => void;
  // Remover sessão
  sessionToRemoveTitle: string | null;
  onConfirmRemoveSession: () => void;
  onCancelRemoveSession: () => void;
  // Código de autenticação do login
  loginLabel: string | null;
  authCode: string;
  authCodeBusy: boolean;
  authCodeError: string | null;
  onAuthCodeChange: (value: string) => void;
  onSubmitAuthCode: () => void;
  onCancelAuthCode: () => void;
};

export const DeskDialogs = memo(function DeskDialogs({
  busy,
  telemetryOpen,
  telemetryBusy,
  onTelemetryConsent,
  decisionOpen,
  order,
  activeBranch,
  projects,
  confirmProjectSlug,
  confirmCommitMessage,
  onCommitMessageChange,
  onSelectConfirmProject,
  onConfirm,
  onReject,
  onDismissDecision,
  sessionToRemoveTitle,
  onConfirmRemoveSession,
  onCancelRemoveSession,
  loginLabel,
  authCode,
  authCodeBusy,
  authCodeError,
  onAuthCodeChange,
  onSubmitAuthCode,
  onCancelAuthCode,
}: DeskDialogsProps) {
  return (
    <>
      <TelemetryConsentDialog
        open={telemetryOpen}
        busy={telemetryBusy}
        onAccept={() => onTelemetryConsent(true)}
        onDecline={() => onTelemetryConsent(false)}
      />
      <DecisionDialog
        open={decisionOpen}
        body={
          order?.confirmationPrompt?.trim() ||
          "Confirma esta ação antes de seguir?"
        }
        risk={order?.risk ?? (order?.highImpact ? "high" : "low")}
        reason={order?.reason ?? null}
        interpretedAction={order?.interpretedAction ?? order?.intent ?? null}
        effectSummary={effectWithCommitMessage(
          order?.effectSummary,
          order?.commitMessage,
          confirmCommitMessage,
        )}
        limitsSummary={order?.limitsSummary ?? null}
        alternatives={order?.alternatives ?? []}
        gitBranch={order?.gitBranch ?? activeBranch ?? null}
        projectSlug={confirmProjectSlug}
        projectLabel={
          projects.find((project) => project.slug === confirmProjectSlug)
            ?.name ?? confirmProjectSlug
        }
        requireCommitMessage={orderNeedsCommitMessage(order)}
        commitMessage={confirmCommitMessage}
        onCommitMessageChange={onCommitMessageChange}
        busy={busy}
        onConfirm={onConfirm}
        onSelectAlternative={(alt) => {
          if (projects.some((p) => p.slug === alt)) {
            onSelectConfirmProject(alt);
          }
        }}
        onReject={onReject}
        onDismiss={onDismissDecision}
      />
      <ConfirmDialog
        open={sessionToRemoveTitle !== null}
        title={
          sessionToRemoveTitle !== null
            ? `Remover a sessão “${sessionToRemoveTitle}”?`
            : "Remover sessão?"
        }
        description="O histórico das solicitações permanece; o contexto do agente desta aba deixa de ser usado."
        confirmLabel="Remover sessão"
        cancelLabel="Cancelar"
        busy={busy}
        busyLabel="Removendo…"
        tone="danger"
        onConfirm={onConfirmRemoveSession}
        onCancel={onCancelRemoveSession}
      />
      <AuthCodeDialog
        open={loginLabel !== null}
        title={
          loginLabel !== null
            ? `Autenticar ${loginLabel}`
            : "Código de autenticação"
        }
        description="A página do navegador mostra um código. Copie e cole aqui para concluir o login no CLI."
        value={authCode}
        busy={authCodeBusy}
        error={authCodeError}
        onChange={onAuthCodeChange}
        onSubmit={onSubmitAuthCode}
        onCancel={onCancelAuthCode}
      />
    </>
  );
});
