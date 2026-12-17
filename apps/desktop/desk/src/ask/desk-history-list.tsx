import { memo, type ComponentProps, type RefObject } from "react";
import type { Order, OrderInbox, Project } from "@/lib/api";
import { markdownPlainText } from "@/components/AgentMarkdown";
import { groupOrdersByDay, intentLabel, shortTime } from "./ask-labels";
import { SkeletonListRows } from "./loading-ui";
import { StatusPill } from "./order-status-ui";
import { InboxIcon } from "./page-icons";
import { PendingInbox } from "./pending-inbox";

type InboxItem = Parameters<
  NonNullable<ComponentProps<typeof PendingInbox>["onSelect"]>
>[0];

export type DeskHistoryListProps = {
  sidebarTab: "inbox" | "history";
  onSidebarTabChange: (tab: "inbox" | "history") => void;
  filteredQueueCount: number;
  datedQueue: ReturnType<typeof groupOrdersByDay>;
  historyLoading: boolean;
  inbox: OrderInbox | null;
  projects: Project[];
  selectedOrderId: string | undefined;
  busy: boolean;
  queueScrollRef: RefObject<HTMLDivElement | null>;
  onFocusOrder: (item: Order) => void;
  onClearInbox: () => void;
  onInboxConfirm: (item: InboxItem) => void;
  onInboxReject: (item: InboxItem) => void;
  onInboxDefer: (item: InboxItem) => void;
  onInboxRetry: (item: InboxItem) => void;
};

export const DeskHistoryList = memo(function DeskHistoryList({
  sidebarTab,
  onSidebarTabChange,
  filteredQueueCount,
  datedQueue,
  historyLoading,
  inbox,
  projects,
  selectedOrderId,
  busy,
  queueScrollRef,
  onFocusOrder,
  onClearInbox,
  onInboxConfirm,
  onInboxReject,
  onInboxDefer,
  onInboxRetry,
}: DeskHistoryListProps) {
  return (
    <>
  <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
    <div className="flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-0.5 shadow-[var(--glass-highlight)] backdrop-blur-xl">
      <button
        type="button"
        onClick={() => onSidebarTabChange("history")}
        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
          sidebarTab === "history"
            ? "bg-[var(--glass-selected)] text-fg shadow-card"
            : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
        }`}
      >
        Solicitações
        {filteredQueueCount > 0 ? (
          <span className="ml-1 tabular-nums text-fg-muted">
            {filteredQueueCount}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        onClick={() => onSidebarTabChange("inbox")}
        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
          sidebarTab === "inbox"
            ? "bg-[var(--glass-selected)] text-fg shadow-card"
            : "text-fg-muted hover:bg-[var(--glass-hover)] hover:text-fg"
        }`}
      >
        Inbox
        {(inbox?.total ?? 0) > 0 ? (
          <span className="ml-1 tabular-nums text-fg-muted">
            {inbox!.total}
          </span>
        ) : null}
      </button>
    </div>
    {sidebarTab === "inbox" && (inbox?.total ?? 0) > 0 ? (
      <button
        type="button"
        disabled={busy}
        onClick={onClearInbox}
        title="Recusa confirmações pendentes e dispensa falhas"
        className="rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-45"
      >
        Limpar
      </button>
    ) : null}
  </div>

  <div
    ref={queueScrollRef}
    className="history-scroll flex min-h-0 flex-1 flex-col overflow-y-auto"
  >
    {sidebarTab === "inbox" ? (
      <PendingInbox
        inbox={inbox}
        projects={projects}
        selectedId={selectedOrderId}
        busy={busy}
        onSelect={onFocusOrder}
        onConfirm={onInboxConfirm}
        onReject={onInboxReject}
        onDefer={onInboxDefer}
        onRetry={onInboxRetry}
      />
    ) : null}
    <div
      className={`flex-1 px-2 pb-3 sm:px-3 ${
        sidebarTab === "history" ? "" : "hidden"
      }`}
    >
      {historyLoading && datedQueue.length === 0 ? (
        <SkeletonListRows count={5} />
      ) : datedQueue.length === 0 ? (
        <div className="mx-1 flex min-h-[9rem] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-8 text-center">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted shadow-card">
            <InboxIcon />
          </span>
          <p className="text-sm font-medium text-fg">
            Nenhuma solicitação ainda
          </p>
          <p className="max-w-[16rem] text-xs leading-relaxed text-fg-muted">
            Escreva, fale ou anexe um arquivo no campo abaixo para
            criar o primeiro.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {datedQueue.map((group) => (
            <section key={group.key}>
              <div className="sticky top-0 z-[1] bg-sidebar/80 px-2 py-1.5 backdrop-blur-xl">
                <h2 className="ui-eyebrow">{group.label}</h2>
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const selected = selectedOrderId === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onFocusOrder(item)}
                        aria-current={selected || undefined}
                        className="ui-row px-2.5 py-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className="min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-medium leading-snug text-fg"
                            title={item.utterance || "(vazio)"}
                          >
                            {item.utterance || "(vazio)"}
                          </p>
                          <StatusPill status={item.status} />
                        </div>
                        <p className="mt-1 truncate text-[11px] text-fg-muted">
                          <span className="tabular-nums">
                            {shortTime(item.createdAt)}
                          </span>
                          {item.projectSlug
                            ? ` · ${item.projectSlug}`
                            : ""}
                          {item.intent
                            ? ` · ${intentLabel(item.intent)}`
                            : ""}
                        </p>
                        {item.agentSummary ? (
                          <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-fg-muted/85">
                            {markdownPlainText(item.agentSummary, 120)}
                          </p>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  </div>
    </>
  );
});
