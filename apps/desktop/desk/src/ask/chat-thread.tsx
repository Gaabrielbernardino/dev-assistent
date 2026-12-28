import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowRightLeft, TriangleAlert } from "lucide-react";
import { AgentMarkdown } from "@/components/AgentMarkdown";
import type { CursorModelInfo, Order } from "@/lib/api";
import { headerStatus } from "./agent-activity";
import { modelNameForId } from "./model-picker";
import { StatusPill } from "./order-status-ui";
import type { QueueInfo } from "./project-activity";
import { QueuedOrderCard } from "./queued-order-card";
import { SubAgentsPanel } from "./sub-agents-panel";
import { ThinkingOrbs } from "./panel-thinking-orbs";
import { ThinkingText } from "./thinking-orb";

/** Uma linha curta pro chat: efeito humano, senão o prompt. */
function decisionLine(order: Order): string {
  const effect = order.effectSummary?.trim();
  if (effect) return effect;
  return (
    order.confirmationPrompt?.trim() ||
    order.message?.trim() ||
    "Confirma esta ação?"
  );
}

function workedForLabel(order: Order, nowMs: number): string | null {
  if (!order.executionStartedAt) return null;
  const start = Date.parse(order.executionStartedAt);
  if (!Number.isFinite(start)) return null;
  const end =
    order.status === "running"
      ? nowMs
      : Date.parse(order.updatedAt || order.createdAt);
  if (!Number.isFinite(end)) return null;
  const secs = Math.max(1, Math.round((end - start) / 1000));
  return `Worked for ${secs}s`;
}

/** Modelo que esta solicitação usou (snapshot gravado; senão o reportado pelo agente). */
function orderModelId(order: Order): string | null {
  return (
    order.modelSelection?.id?.trim() ||
    order.agentUsage?.modelId?.trim() ||
    null
  );
}

/**
 * Failover de cota: segue a cadeia de filhas até a última e devolve o modelo
 * dela (null se não houve troca ou se a troca manteve o mesmo modelo).
 */
function replacementModelId(
  order: Order,
  failoverChildByParent: Map<string, Order>,
): string | null {
  const original = orderModelId(order);
  let last: Order | null = null;
  let cursor = failoverChildByParent.get(order.id);
  const seen = new Set<string>([order.id]);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    last = cursor;
    cursor = failoverChildByParent.get(cursor.id);
  }
  if (!last) return null;
  const replacement = orderModelId(last);
  if (!replacement || replacement === original) return null;
  return replacement;
}

function dayKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Hoje, Ontem, dia da semana (últimos 7 dias) ou data por extenso. */
function dayLabel(iso: string, nowMs: number): string {
  const d = new Date(Date.parse(iso));
  const now = new Date(nowMs);
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  if (diffDays < 7) {
    const name = d.toLocaleDateString("pt-BR", { weekday: "long" });
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return d.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      className="flex items-center gap-3 pt-1 text-[11px] font-medium uppercase tracking-wide text-fg-muted"
    >
      <span className="h-px flex-1 bg-line/60" />
      <span>{label}</span>
      <span className="h-px flex-1 bg-line/60" />
    </div>
  );
}

function assistantBody(order: Order): string {
  if (order.status === "running") {
    const stream = order.agentProgress?.assistantText?.trim();
    if (stream) return stream;
    return "";
  }
  if (order.status === "needs_confirmation") {
    return (
      order.confirmationPrompt?.trim() ||
      order.message?.trim() ||
      order.agentSummary?.trim() ||
      ""
    );
  }
  return (
    order.agentSummary?.trim() ||
    order.message?.trim() ||
    order.confirmationPrompt?.trim() ||
    ""
  );
}

type ChatMessageProps = {
  item: Order;
  showDay: boolean;
  dayText: string;
  focused: boolean;
  /** Só muda a cada segundo para ordens em execução; 0 nas demais. */
  nowMs: number;
  /** Modelo que executou (ou foi escolhido para) esta solicitação. */
  modelLabel: string | null;
  /** Modelo que entrou no lugar após failover (null = sem troca). */
  replacementModelLabel: string | null;
  /** Oculta a bolha da pergunta (continuação automática após failover). */
  hideUserPrompt?: boolean;
  canOpenFile: boolean;
  decisionBusy: boolean;
  onSelectOrder: (order: Order) => void;
  onConfirmOrder: (order: Order) => void;
  onRejectOrder: (order: Order) => void;
  queueInfo: QueueInfo | null;
  onOpenQueueBlocker: () => void;
  onLeaveQueue: (order: Order) => void;
  onOpenProjectFile: (path: string) => void;
};

/**
 * Memoizado: digitar no composer re-renderiza a página inteira, e sem isso
 * todo markdown do histórico era re-parseado a cada tecla.
 */
const ChatMessage = memo(function ChatMessage({
  item,
  showDay,
  dayText,
  focused,
  nowMs,
  modelLabel,
  replacementModelLabel,
  hideUserPrompt = false,
  canOpenFile,
  decisionBusy,
  onSelectOrder,
  onConfirmOrder,
  onRejectOrder,
  queueInfo,
  onOpenQueueBlocker,
  onLeaveQueue,
  onOpenProjectFile,
}: ChatMessageProps) {
  const queued = item.status === "accepted_stub" && Boolean(item.queuedAt);
  const body = queued ? "" : assistantBody(item);
  const worked = workedForLabel(item, nowMs);
  const streaming =
    item.status === "running" &&
    Boolean(item.agentProgress?.assistantText?.trim());
  const phaseLabel =
    item.status === "running" ? headerStatus(item.agentProgress) : null;
  const needsDecision = item.status === "needs_confirmation" && !item.userAsk;

  return (
    <Fragment>
    {showDay ? (
      <DaySeparator label={dayText} />
    ) : null}
    <article
      data-order-id={item.id}
      data-focused={focused ? "true" : undefined}
      className="flex flex-col gap-5"
    >
      {!hideUserPrompt ? (
        <button
          type="button"
          onClick={() => onSelectOrder(item)}
          className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-subtle px-3.5 py-2 text-left text-[15px] leading-relaxed text-fg transition hover:bg-[var(--glass-hover)]"
        >
          {item.utterance || "(vazio)"}
        </button>
      ) : null}

      <div className="mr-auto w-full text-left">
        <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[12px] text-fg-muted">
          {worked ? (
            <span className="tabular-nums">{worked}</span>
          ) : null}
          {replacementModelLabel ? (
            <span
              className="inline-flex items-center gap-1"
              title={
                modelLabel
                  ? `${modelLabel} foi substituído por ${replacementModelLabel}`
                  : `Substituído por ${replacementModelLabel}`
              }
            >
              {worked ? <span aria-hidden="true">·</span> : null}
              <ArrowRightLeft
                aria-label="Modelo substituído"
                className="h-3 w-3 shrink-0 text-warning"
              />
              <span>{replacementModelLabel}</span>
            </span>
          ) : modelLabel ? (
            <span className="inline-flex items-center gap-1">
              {worked ? <span aria-hidden="true">·</span> : null}
              <span>{modelLabel}</span>
            </span>
          ) : null}
          {item.status !== "running" &&
          item.status !== "done" &&
          !queued &&
          !needsDecision ? (
            <StatusPill status={item.status} />
          ) : null}
        </div>

        {queued ? (
          <QueuedOrderCard
            info={queueInfo}
            busy={decisionBusy}
            onOpenBlocker={onOpenQueueBlocker}
            onLeaveQueue={() => onLeaveQueue(item)}
          />
        ) : needsDecision ? (
          <div
            role="group"
            aria-label="Confirmação necessária"
            className="flex flex-col gap-3"
          >
            <div className="flex items-start gap-2">
              <TriangleAlert
                aria-hidden="true"
                className="mt-[3px] h-4 w-4 shrink-0 text-warning"
              />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-[15px] leading-relaxed text-fg">
                  {decisionLine(item)}
                </p>
                {item.limitsSummary?.trim() ? (
                  <p className="text-[13px] text-fg-muted">
                    {item.limitsSummary.trim()}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2 pl-6">
              <button
                type="button"
                disabled={decisionBusy}
                onClick={() => {
                  onSelectOrder(item);
                  onConfirmOrder?.(item);
                }}
                className="ui-btn ui-btn-primary ui-btn-sm"
              >
                Confirmar
              </button>
              <button
                type="button"
                disabled={decisionBusy}
                onClick={() => {
                  onSelectOrder(item);
                  onRejectOrder?.(item);
                }}
                className="ui-btn ui-btn-ghost ui-btn-sm"
              >
                Recusar
              </button>
            </div>
          </div>
        ) : body ? (
          <div
            className={
              streaming
                ? "text-[15px] leading-relaxed text-fg after:ml-0.5 after:inline-block after:h-[1.05em] after:w-[2px] after:animate-pulse after:bg-fg/70 after:align-[-0.1em] after:content-['']"
                : "text-[15px] leading-relaxed text-fg"
            }
          >
            <AgentMarkdown
              content={body}
              onOpenProjectFile={canOpenFile ? onOpenProjectFile : undefined}
            />
          </div>
        ) : null}

        {item.subAgents && item.subAgents.length > 0 ? (
          <div className={body ? "mt-3" : ""}>
            <SubAgentsPanel runs={item.subAgents} />
          </div>
        ) : null}

        {item.status === "running" && !needsDecision ? (
          <div
            role="status"
            aria-live="polite"
            className={`flex min-w-0 items-center gap-2.5 text-[13px] ${
              body ? "mt-2.5" : ""
            }`}
          >
            <ThinkingOrbs
              state="thinking"
              size={28}
              tone="current"
              interactive={false}
              label="Pensando"
              className="text-fg"
            />
            <span className="min-w-0 truncate">
              <ThinkingText text={phaseLabel || "Pensando…"} />
            </span>
          </div>
        ) : null}
      </div>
    </article>
    </Fragment>
  );
});

type ChatThreadProps = {
  orders: Order[];
  focusedOrderId: string | null;
  onSelectOrder: (order: Order) => void;
  onOpenProjectFile?: (path: string) => void;
  onConfirmOrder?: (order: Order) => void;
  onRejectOrder?: (order: Order) => void;
  decisionBusy?: boolean;
  queueInfo: Map<string, QueueInfo>;
  onOpenQueueBlocker: () => void;
  onLeaveQueue: (order: Order) => void;
  composer: ReactNode;
  emptyHint?: string;
  /** Catálogo de modelos do agente atual (nomes legíveis; ids fora dele saem crus). */
  models?: CursorModelInfo[];
};

const EMPTY_MODELS: CursorModelInfo[] = [];

export function ChatThread({
  orders,
  focusedOrderId,
  onSelectOrder,
  onOpenProjectFile,
  onConfirmOrder,
  onRejectOrder,
  decisionBusy = false,
  queueInfo,
  onOpenQueueBlocker,
  onLeaveQueue,
  composer,
  emptyHint = "Envie uma mensagem para começar o chat desta sessão.",
  models = EMPTY_MODELS,
}: ChatThreadProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const stickToEndRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Callbacks do pai são closures novas a cada render; via ref ficam estáveis
  // e não invalidam o memo das mensagens.
  const handlersRef = useRef({
    onSelectOrder,
    onConfirmOrder,
    onRejectOrder,
    onOpenProjectFile,
  });
  useLayoutEffect(() => {
    handlersRef.current = {
      onSelectOrder,
      onConfirmOrder,
      onRejectOrder,
      onOpenProjectFile,
    };
  });
  const selectOrder = useCallback(
    (o: Order) => handlersRef.current.onSelectOrder(o),
    [],
  );
  const confirmOrder = useCallback(
    (o: Order) => handlersRef.current.onConfirmOrder?.(o),
    [],
  );
  const rejectOrder = useCallback(
    (o: Order) => handlersRef.current.onRejectOrder?.(o),
    [],
  );
  const openFile = useCallback(
    (path: string) => handlersRef.current.onOpenProjectFile?.(path),
    [],
  );
  const canOpenFile = Boolean(onOpenProjectFile);

  // Chronological (oldest → newest).
  const thread = useMemo(() => [...orders].reverse(), [orders]);

  const orderIds = useMemo(() => new Set(orders.map((o) => o.id)), [orders]);

  const failoverChildByParent = useMemo(() => {
    const map = new Map<string, Order>();
    for (const o of orders) {
      if (o.quotaFailover && o.retriedFromOrderId) {
        map.set(o.retriedFromOrderId, o);
      }
    }
    return map;
  }, [orders]);

  const hasRunning = useMemo(
    () => orders.some((o) => o.status === "running"),
    [orders],
  );

  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  useEffect(() => {
    if (!stickToEndRef.current) return;
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [orders, thread.length]);

  // Ao selecionar uma solicitação, rola o chat até a pergunta dela.
  const lastFocusedRef = useRef<string | null>(focusedOrderId);
  useEffect(() => {
    if (!focusedOrderId || lastFocusedRef.current === focusedOrderId) return;
    lastFocusedRef.current = focusedOrderId;
    const el = scrollerRef.current;
    if (!el) return;
    // Solicitação nova (a mais recente): mantém o chat no fim, sem empurrar para cima.
    if (thread[thread.length - 1]?.id === focusedOrderId) {
      stickToEndRef.current = true;
      el.scrollTop = el.scrollHeight;
      return;
    }
    const target = Array.from(
      el.querySelectorAll<HTMLElement>("[data-order-id]"),
    ).find((n) => n.dataset.orderId === focusedOrderId);
    if (!target) return;
    stickToEndRef.current = false;
    // Rola só o contêiner do chat (scrollIntoView também move ancestrais e
    // empurrava o composer para cima).
    const top =
      target.getBoundingClientRect().top -
      el.getBoundingClientRect().top +
      el.scrollTop -
      16;
    el.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedOrderId]);

  function onScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearEnd = distance < 80;
    stickToEndRef.current = nearEnd;
    setShowJump(!nearEnd);
  }

  function scrollToEnd() {
    const el = scrollerRef.current;
    if (!el) return;
    stickToEndRef.current = true;
    setShowJump(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-transparent">
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-1 py-4"
      >
        {thread.length === 0 ? (
          <p className="mx-auto max-w-3xl pt-16 text-center text-sm text-fg-muted">
            {emptyHint}
          </p>
        ) : (
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-7">
            {thread.map((item, index) => {
              const key = dayKey(item.createdAt);
              const prevKey =
                index > 0 ? dayKey(thread[index - 1].createdAt) : null;
              const showDay = key !== null && key !== prevKey;
              const hideUserPrompt = Boolean(
                item.quotaFailover &&
                  item.retriedFromOrderId &&
                  orderIds.has(item.retriedFromOrderId),
              );
              return (
                <ChatMessage
                  key={item.id}
                  item={item}
                  showDay={showDay}
                  dayText={showDay ? dayLabel(item.createdAt, nowMs) : ""}
                  focused={item.id === focusedOrderId}
                  nowMs={item.status === "running" ? nowMs : 0}
                  modelLabel={modelNameForId(orderModelId(item), models)}
                  replacementModelLabel={modelNameForId(
                    replacementModelId(item, failoverChildByParent),
                    models,
                  )}
                  hideUserPrompt={hideUserPrompt}
                  canOpenFile={canOpenFile}
                  decisionBusy={decisionBusy}
                  onSelectOrder={selectOrder}
                  onConfirmOrder={confirmOrder}
                  onRejectOrder={rejectOrder}
                  queueInfo={queueInfo.get(item.id) ?? null}
                  onOpenQueueBlocker={onOpenQueueBlocker}
                  onLeaveQueue={onLeaveQueue}
                  onOpenProjectFile={openFile}
                />
              );
            })}
          </div>
        )}
      </div>

      {showJump ? (
        <button
          type="button"
          onClick={scrollToEnd}
          className="absolute bottom-[5.5rem] left-1/2 z-10 -translate-x-1/2 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs font-medium text-fg shadow-card backdrop-blur-md transition hover:bg-subtle"
        >
          Scroll to end ↓
        </button>
      ) : null}

      <div className="shrink-0 bg-transparent px-1 pb-3 pt-1">
        {composer}
      </div>
    </div>
  );
}
