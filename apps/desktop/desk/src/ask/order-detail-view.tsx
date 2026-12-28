import { memo, type ReactNode } from "react";
import type {
  AgentBackendId,
  ConflictStatus,
  DeskSession,
  ModelSelection,
  Order,
} from "@/lib/api";
import { AgentMarkdown } from "@/components/AgentMarkdown";
import { EffectLine } from "@/components/EffectLine";
import { intentLabel, shortTime } from "./ask-labels";
import {
  brandIconClassName,
  modelBrandIconSrc,
  providerIconSrc,
} from "./agent-icons";
import { AgentUsagePanel } from "./agent-usage-ui";
import type { QueueInfo } from "./project-activity";
import { QueuedOrderCard } from "./queued-order-card";
import { SubAgentsPanel } from "./sub-agents-panel";
import { LoadingLabel } from "./loading-ui";
import {
  AgentRunningPanel,
  OrderOutcomeHint,
} from "./order-status-ui";
import { StatusOrb } from "./panel-thinking-orbs";
import { routingPreferenceLabel } from "./routing-picker";
import { orderNeedsCommitMessage, sourceLabel } from "./desk-helpers";
import {
  CheckIcon,
  CopyIcon,
  DetailItem,
  InfoIcon,
  PaperclipIcon,
  RetryIcon,
  UndoIcon,
  providerLabel,
} from "./page-icons";

export type StageAskProgress = {
  orderId: string;
  step: number;
  total: number;
};

type OrderDetailsCardProps = {
  order: Order;
  effectiveProvider: AgentBackendId | null | undefined;
  orderModelSelection: ModelSelection | null | undefined;
  orderModelFocusLabel: ReactNode;
};

const OrderDetailsCard = memo(function OrderDetailsCard({
  order,
  effectiveProvider,
  orderModelSelection,
  orderModelFocusLabel,
}: OrderDetailsCardProps) {
  // O snapshot da mesa pode marcar "local" (git na mesa).
  const agentProvider = order.agentProvider as AgentBackendId | "local" | null | undefined;
  return (
<section className="ui-card overflow-hidden">
  <header className="ui-card-header">
    <h3 className="text-sm font-semibold tracking-tight">
      Detalhes
    </h3>
  </header>
  <dl className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 text-sm sm:grid-cols-3">
    <DetailItem label="Projeto">
      {order.projectSlug ?? "—"}
    </DetailItem>
    <DetailItem label="Intenção">
      {intentLabel(order.intent)}
    </DetailItem>
    {order.commitMessage ? (
      <DetailItem label="Mensagem do commit">
        <span className="break-words">{order.commitMessage}</span>
      </DetailItem>
    ) : null}
    <DetailItem label="Agente">
      {agentProvider === "local" ? (
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="grid h-3.5 w-3.5 place-items-center rounded-[3px] border border-line bg-subtle text-[9px] font-bold text-fg-muted"
          >
            L
          </span>
          Agente local
        </span>
      ) : agentProvider ? (
        <span className="inline-flex items-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={providerIconSrc(agentProvider)}
            alt=""
            width={14}
            height={14}
            className={`h-3.5 w-3.5 ${brandIconClassName(providerIconSrc(agentProvider))}`}
          />
          {providerLabel(agentProvider)}
        </span>
      ) : effectiveProvider ? (
        <span className="inline-flex items-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={providerIconSrc(effectiveProvider)}
            alt=""
            width={14}
            height={14}
            className={`h-3.5 w-3.5 ${brandIconClassName(providerIconSrc(effectiveProvider))}`}
          />
          {providerLabel(effectiveProvider)}
        </span>
      ) : (
        "—"
      )}
    </DetailItem>
    <DetailItem label="Modelo">
      {agentProvider === "local" ? (
        <span className="text-fg-muted">git na mesa</span>
      ) : orderModelFocusLabel ? (
        <span
          className="inline-flex min-w-0 items-center gap-1.5"
          title="Modelo e nível (effort) desta solicitação"
        >
          {(() => {
            const modelIcon = modelBrandIconSrc(
              orderModelSelection?.id,
              agentProvider ?? effectiveProvider,
            );
            return modelIcon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={modelIcon}
                alt=""
                width={14}
                height={14}
                className={`h-3.5 w-3.5 shrink-0 ${brandIconClassName(modelIcon)}`}
              />
            ) : null;
          })()}
          <span className="truncate">
            {orderModelFocusLabel}
          </span>
        </span>
      ) : (
        "—"
      )}
    </DetailItem>
    {order.modelRouting ? (
      <DetailItem label="Escolha">
        <span
          className="inline-flex min-w-0 flex-col gap-0.5"
          title="Agente, modelo e esforço escolhidos automaticamente (modo Inteligente)"
        >
          <span className="font-medium text-accent">
            Inteligente · {routingPreferenceLabel(order.modelRouting.preference)}
          </span>
          <span className="text-fg-muted">{order.modelRouting.reason}</span>
        </span>
      </DetailItem>
    ) : null}
    <DetailItem label="Alto impacto">
      {order.highImpact ? (
        <span className="text-warning">
          Sim
          {order.highImpactSource === "diff"
            ? " — diff (manter/desfazer)"
            : order.highImpactSource === "operation"
              ? " — operação"
              : order.highImpactSource === "utterance"
                ? " — frase"
                : " — exige confirmação"}
        </span>
      ) : (
        "Não"
      )}
    </DetailItem>
    {order.decisionAudit ? (
      <DetailItem label="Decisão">
        <span className="flex flex-col gap-0.5">
          <span>
            {order.decisionAudit.action === "confirm"
              ? "Confirmado"
              : "Recusado"}{" "}
            por {order.decisionAudit.actor}
          </span>
          <span className="text-xs text-fg-muted tabular-nums">
            {new Date(
              order.decisionAudit.decidedAt,
            ).toLocaleString("pt-BR")}
          </span>
          {order.decisionAudit.reason ? (
            <span className="text-xs text-fg-muted">
              {order.decisionAudit.reason}
            </span>
          ) : null}
        </span>
      </DetailItem>
    ) : null}
    <DetailItem label="Confiança">
      <span className="flex items-center gap-2">
        <span className="tabular-nums">
          {Math.round((order.confidence ?? 0) * 100)}%
        </span>
        <span
          aria-hidden
          className="h-1.5 w-14 overflow-hidden rounded-full bg-subtle"
        >
          <span
            className="block h-full rounded-full bg-fg/70"
            style={{
              width: `${Math.round((order.confidence ?? 0) * 100)}%`,
            }}
          />
        </span>
      </span>
    </DetailItem>
    {order.agentId ? (
      <DetailItem label="Sessão do agente">
        <span className="text-success">Cursor ligada</span>
      </DetailItem>
    ) : null}
  </dl>
</section>
  );
});

export type OrderDetailViewProps = {
  order: Order;
  session: DeskSession | null;
  conflictStatus: ConflictStatus | null;
  busy: boolean;
  canRetry: boolean;
  canUndo: boolean;
  /** Por que não dá para desfazer agora (agente rodando, decisão pendente). */
  undoBlockedReason: string | null;
  queueInfo: QueueInfo | null;
  summaryCopied: boolean;
  stageAsk: StageAskProgress | null;
  confirmProjectSlug: string;
  effectiveProvider: AgentBackendId | null | undefined;
  orderModelSelection: ModelSelection | null | undefined;
  orderModelFocusLabel: ReactNode;
  canOpenProjectFile: boolean;
  onResolveConflicts: () => void;
  onStop: () => void;
  onRetry: () => void;
  onUndo: () => void;
  onReject: () => void;
  onConfirm: () => void;
  onReopenDecision: () => void;
  onCopySummary: () => void;
  onFollowUp: (utterance: string, orderId: string) => void;
  onOpenQueueBlocker: () => void;
  onLeaveQueue: (order: Order) => void;
  onOpenProjectFile: (path: string) => void;
};

export const OrderDetailView = memo(function OrderDetailView({
  order,
  session,
  conflictStatus,
  busy,
  canRetry,
  canUndo,
  undoBlockedReason,
  queueInfo,
  summaryCopied,
  stageAsk,
  confirmProjectSlug,
  effectiveProvider,
  orderModelSelection,
  orderModelFocusLabel,
  canOpenProjectFile,
  onResolveConflicts,
  onStop,
  onRetry,
  onUndo,
  onReject,
  onConfirm,
  onReopenDecision,
  onCopySummary,
  onFollowUp,
  onOpenQueueBlocker,
  onLeaveQueue,
  onOpenProjectFile,
}: OrderDetailViewProps) {
  const queued = order.status === "accepted_stub" && Boolean(order.queuedAt);
  return (
    <>
{(conflictStatus?.files.length ?? 0) > 0 ? (
  <div className="shrink-0 border-b border-danger/25 bg-danger/10 px-4 py-2.5 sm:px-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-danger">
        {conflictStatus!.files.length} arquivo(s) em conflito
        {conflictStatus!.kind !== "none"
          ? ` (${conflictStatus!.kind})`
          : ""}
        . Escolha local/remote no painel de diffs.
      </p>
      <button
        type="button"
        onClick={onResolveConflicts}
        className="ui-btn ui-btn-sm border border-danger/30 bg-danger/15 text-danger hover:bg-danger/25"
      >
        Resolver conflitos
      </button>
    </div>
  </div>
) : null}
{/* Cabeçalho da solicitação em foco (fixo, ações sempre visíveis) */}
<div className="shrink-0 border-b border-line/70 bg-surface/60 px-4 py-3.5 backdrop-blur-xl sm:px-5">
  <div className="flex w-full flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span className="tabular-nums">
          {shortTime(order.createdAt)}
        </span>
        <span aria-hidden>·</span>
        <span>{sourceLabel(order.source)}</span>
      </div>
      <h2
        className="mt-2 line-clamp-3 min-w-0 break-words text-lg font-semibold leading-snug tracking-tight sm:text-xl"
        title={order.utterance || "(solicitação vazia)"}
      >
        {order.utterance || "(solicitação vazia)"}
      </h2>
      {order.attachments && order.attachments.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {order.attachments.map((a) => (
            <span
              key={a.name}
              className="inline-flex max-w-[14rem] items-center gap-1 rounded-md border border-line bg-subtle px-2 py-0.5 text-[11px] text-fg-muted"
            >
              <PaperclipIcon />
              <span className="truncate">{a.name}</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {order.status === "running" ? (
        <button
          type="button"
          onClick={onStop}
          disabled={busy}
          aria-busy={busy || undefined}
          className="ui-btn ui-btn-danger ui-btn-sm"
        >
          {busy ? (
            <LoadingLabel loading loadingText="Parando…">
              Parar
            </LoadingLabel>
          ) : (
            <>
              <span
                aria-hidden
                className="inline-block h-2.5 w-2.5 rounded-[2px] bg-danger"
              />
              Parar
            </>
          )}
        </button>
      ) : null}
      {canRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          aria-busy={busy || undefined}
          className="ui-btn ui-btn-primary ui-btn-sm"
          title="Reenvia esta mesma solicitação (texto e anexos) sem digitar de novo"
        >
          <LoadingLabel loading={busy} loadingText="Reenviando…">
            <>
              <RetryIcon />
              Tentar de novo
            </>
          </LoadingLabel>
        </button>
      ) : null}
      {canUndo ? (
        <button
          type="button"
          onClick={onUndo}
          disabled={busy || Boolean(undoBlockedReason)}
          aria-busy={busy || undefined}
          className="ui-btn ui-btn-secondary ui-btn-sm"
          title={
            undoBlockedReason ??
            "Restaura o código ao estado de antes desta solicitação"
          }
        >
          <LoadingLabel loading={busy} loadingText="Desfazendo…">
            <>
              <UndoIcon />
              Desfazer
            </>
          </LoadingLabel>
        </button>
      ) : null}
    </div>
  </div>
</div>

<div className="history-scroll min-h-0 flex-1 overflow-y-auto">
  <div className="flex w-full flex-col gap-4 px-4 py-4 sm:px-5">
    {order.limitViolation && order.message ? (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm leading-relaxed text-danger"
      >
        <InfoIcon />
        <span className="min-w-0">{order.message}</span>
      </p>
    ) : order.message &&
    !queued &&
    order.status !== "rejected" &&
    order.status !== "running" &&
    order.status !== "failed" &&
    order.status !== "error" ? (
      <p className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-fg-muted">
        <InfoIcon />
        <span className="min-w-0">{order.message}</span>
      </p>
    ) : null}

    {queued ? (
      <QueuedOrderCard
        info={queueInfo}
        busy={busy}
        onOpenBlocker={onOpenQueueBlocker}
        onLeaveQueue={() => onLeaveQueue(order)}
      />
    ) : null}

    <OrderOutcomeHint order={order} />

    {order.status === "accepted_stub" ||
    order.status === "running" ? (
      <EffectLine
        effect={order.effectSummary}
        limits={order.limitsSummary}
      />
    ) : null}

    {order.status === "needs_confirmation" && order.userAsk ? (
      <div className="rounded-xl border border-accent/30 bg-accent-soft/30 px-3.5 py-3">
        <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-accent">
          {order.userAsk.kind === "gate"
            ? "Portão"
            : order.userAsk.kind === "definitions"
              ? "Definições"
              : "Perguntas"}{" "}
          · responda no campo abaixo
        </p>
        <p className="mt-1 text-sm font-medium text-fg">
          {order.userAsk.title}
        </p>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">
          {stageAsk && stageAsk.orderId === order.id
            ? `Pergunta ${stageAsk.step + 1} de ${stageAsk.total} — use o textarea da mesa.`
            : "As perguntas aparecem no campo de mensagem da mesa."}
        </p>
      </div>
    ) : order.status === "needs_confirmation" ? (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/8 px-3.5 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <StatusOrb
            state="waiting"
            tone="warning"
            size={34}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-fg">
              Aguardando sua decisão
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-fg-muted">
              {order.confirmationPrompt ??
                "Confirma esta solicitação de alto impacto?"}
            </p>
            {order.effectSummary ? (
              <p className="mt-1 text-xs leading-relaxed text-fg">
                {order.effectSummary}
                {order.limitsSummary ? (
                  <span className="text-fg-muted">
                    {" "}
                    {order.limitsSummary}
                  </span>
                ) : null}
              </p>
            ) : null}
            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-fg/55">
              {order.interpretedAction || order.intent ? (
                <span>
                  Alvo:{" "}
                  {order.interpretedAction || order.intent}
                </span>
              ) : null}
              {order.projectSlug ? (
                <span>Projeto: {order.projectSlug}</span>
              ) : null}
              {(order.gitBranch || session?.activeBranch) && (
                <span className="font-mono">
                  {order.gitBranch || session?.activeBranch}
                </span>
              )}
              {order.risk ? (
                <span>
                  Risco:{" "}
                  {order.risk === "high"
                    ? "alto"
                    : order.risk === "medium"
                      ? "médio"
                      : "baixo"}
                </span>
              ) : null}
            </p>
            {order.reason ? (
              <p className="mt-1 line-clamp-2 text-[11px] text-fg/55">
                {order.reason}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!orderNeedsCommitMessage(order) &&
          Boolean(
            confirmProjectSlug.trim() ||
              order.projectSlug ||
              session?.activeProjectSlug,
          ) ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={onReject}
                className="ui-btn ui-btn-ghost ui-btn-sm"
              >
                Recusar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm()}
                className="ui-btn ui-btn-primary ui-btn-sm"
              >
                Confirmar
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={onReopenDecision}
            className={`ui-btn ui-btn-sm ${
              !orderNeedsCommitMessage(order) &&
              Boolean(
                confirmProjectSlug.trim() ||
                  order.projectSlug ||
                  session?.activeProjectSlug,
              )
                ? "ui-btn-secondary"
                : "ui-btn-primary"
            }`}
          >
            Abrir
          </button>
        </div>
      </div>
    ) : null}

    {order.subAgents && order.subAgents.length > 0 ? (
      <SubAgentsPanel runs={order.subAgents} />
    ) : null}

    {order.agentSummary ? (
      <article className="ui-card overflow-hidden">
        <header className="ui-card-header">
          <h3 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            {order.status === "done" ? (
              <StatusOrb state="done" tone="success" size={30} />
            ) : order.status === "error" ||
              order.status === "failed" ? (
              <StatusOrb
                state="error"
                tone="destructive"
                size={30}
              />
            ) : null}
            Resultado do agente
          </h3>
          <div className="flex items-center gap-2">
            {order.agentRunId ? (
              <span className="ui-kbd">
                run {order.agentRunId.slice(0, 8)}
              </span>
            ) : null}
            <button
              type="button"
              onClick={onCopySummary}
              className="ui-icon-btn"
              title={
                summaryCopied
                  ? "Copiado"
                  : "Copiar resposta do agente"
              }
              aria-label={
                summaryCopied
                  ? "Resposta copiada"
                  : "Copiar resposta do agente"
              }
            >
              {summaryCopied ? <CheckIcon /> : <CopyIcon />}
            </button>
          </div>
        </header>
        <div className="p-4">
          {order.agentUsage ? (
            <div className="mb-3">
              <AgentUsagePanel usage={order.agentUsage} />
            </div>
          ) : null}
          <AgentMarkdown
            content={order.agentSummary}
            onOpenProjectFile={
              canOpenProjectFile ? onOpenProjectFile : undefined
            }
          />
        </div>
      </article>
    ) : order.status === "running" ? (
      <AgentRunningPanel order={order} />
    ) : null}

    {order.status === "done" &&
    (order.followUps?.length ?? 0) > 0 ? (
      <section className="space-y-2">
        <h3 className="ui-eyebrow">Próximos passos</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {order.followUps!.map((step) => (
            <button
              key={`${step.label}:${step.utterance}`}
              type="button"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => onFollowUp(step.utterance, order.id)}
              title={step.utterance}
              className={`group flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm font-medium transition disabled:opacity-50 ${
                step.recommended
                  ? "border-fg bg-fg text-on-fg hover:bg-fg/85"
                  : "ui-card text-fg hover:border-line-strong"
              }`}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <LoadingLabel
                  loading={busy}
                  loadingText="Enviando…"
                  className="justify-start"
                >
                  {step.label}
                </LoadingLabel>
                {step.recommended && !busy ? (
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-on-fg/70">
                    Recomendado
                  </span>
                ) : null}
              </span>
              <span
                aria-hidden
                className="shrink-0 transition-transform group-hover:translate-x-0.5"
              >
                →
              </span>
            </button>
          ))}
        </div>
      </section>
    ) : null}

<OrderDetailsCard
 order={order}
 effectiveProvider={effectiveProvider}
 orderModelSelection={orderModelSelection}
 orderModelFocusLabel={orderModelFocusLabel}
 />

    {order.status === "done" && order.projectSlug ? (
      <p className="text-xs leading-relaxed text-fg-muted">
        Próximas solicitações sem citar o projeto usam{" "}
        <strong className="font-medium text-fg">
          {order.projectSlug}
        </strong>{" "}
        enquanto a sessão estiver ativa.
      </p>
    ) : null}
  </div>
</div>
    </>
  );
});
