import { memo, type ComponentProps } from "react";
import type {
  AgentBackendStatus,
  CursorModelInfo,
  DeskSession,
  ModelSelection,
  Project,
  RoutingMode,
  RoutingPreference,
} from "@/lib/api";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WindowChrome } from "@/components/WindowChrome";
import { AccountUsageMenu } from "./account-usage-panel";
import { BranchPicker } from "./branch-picker";
import { GitTerminalPanel } from "./git-terminal-panel";
import { SkeletonPill } from "./loading-ui";
import { ModelPicker } from "./model-picker";
import { StatusOrb } from "./panel-thinking-orbs";
import { ProjectToolingPanel } from "./project-tooling-panel";
import { ProviderPicker } from "./provider-picker";
import {
  RoutingModePicker,
  type RoutingPatch,
} from "./routing-picker";
import { CloseIcon } from "./page-icons";

function openSettings() {
  window.location.hash = "#/settings";
}

export type DeskHeaderProps = {
  deskBooting: boolean;
  openProjectTabs: string[];
  projects: Project[];
  session: DeskSession | null;
  projectsNavLocked: boolean;
  showProjectBootstrap: boolean;
  attentionCount: number;
  runningCount: number;
  deskLocked: boolean;
  /** Agente rodando em qualquer sessão do projeto: branch não pode mudar. */
  branchLockedReason: string | null;
  agentBackends: AgentBackendStatus[];
  effectiveProvider: ComponentProps<typeof ProviderPicker>["selectedId"];
  agentBackendsRefreshing: boolean;
  showModelPicker: boolean;
  agentModels: CursorModelInfo[];
  modelSelection: ModelSelection | null;
  deskToolingEnabled: boolean;
  deskProjectLabel: string | null | undefined;
  stageHint: string;
  statusDotClass: string;
  error: string | null;
  onSelectProject: (slug: string) => void;
  onCloseProjectTab: (slug: string) => void;
  openProjectBootstrap: () => void;
  onBranchChange: (branch: string) => void;
  onProviderChange: ComponentProps<typeof ProviderPicker>["onChange"];
  onRefreshBackends: () => void | Promise<void>;
  onRefreshModels: () => void | Promise<void>;
  onAgentLogin: NonNullable<ComponentProps<typeof ProviderPicker>["onLogin"]>;
  onModelChange: ComponentProps<typeof ModelPicker>["onChange"];
  routingMode: RoutingMode;
  routingPreference: RoutingPreference;
  onRoutingChange: (patch: RoutingPatch) => void;
  onOpenConflict: (path: string) => void;
};

export const DeskHeader = memo(function DeskHeader({
  deskBooting,
  openProjectTabs,
  projects,
  session,
  projectsNavLocked,
  showProjectBootstrap,
  attentionCount,
  runningCount,
  deskLocked,
  branchLockedReason,
  agentBackends,
  effectiveProvider,
  agentBackendsRefreshing,
  showModelPicker,
  agentModels,
  modelSelection,
  deskToolingEnabled,
  deskProjectLabel,
  stageHint,
  statusDotClass,
  error,
  onSelectProject,
  onCloseProjectTab,
  openProjectBootstrap,
  onBranchChange,
  onProviderChange,
  onRefreshBackends,
  onRefreshModels,
  onAgentLogin,
  onModelChange,
  routingMode,
  routingPreference,
  onRoutingChange,
  onOpenConflict,
}: DeskHeaderProps) {
  return (
  <header className="relative z-50 shrink-0 border-b border-line/70 bg-surface/75 backdrop-blur-xl">
    <div className="desk-titlebar desk-titlebar-row flex h-10 items-center gap-2 px-2 sm:px-3">
      <div className="desk-no-drag flex shrink-0 items-center">
        <BrandLogo className="h-7 w-8" />
      </div>

      <div className="desk-no-drag flex min-w-0 flex-1 items-center gap-1.5">
        <div
          role="tablist"
          aria-label="Projetos abertos"
          className="flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          {deskBooting ? (
            <SkeletonPill className="h-7 w-28" />
          ) : (
            openProjectTabs.map((slug) => {
              const project =
                projects.find((item) => item.slug === slug) ?? null;
              const label = project?.name ?? slug;
              const active = session?.activeProjectSlug === slug;
              return (
                <div
                  key={slug}
                  role="tab"
                  aria-selected={active}
                  className={`group inline-flex h-7 max-w-[11rem] shrink-0 items-center overflow-hidden rounded-md border text-[12px] font-medium transition ${
                    active
                      ? "border-line-strong bg-subtle text-fg"
                      : "border-transparent text-fg-muted hover:border-line hover:bg-[var(--glass-hover)] hover:text-fg"
                  }`}
                >
                  <button
                    type="button"
                    disabled={projectsNavLocked}
                    onClick={() => onSelectProject(slug)}
                    title={
                      project?.localPath
                        ? `${label} — ${project.localPath}`
                        : label
                    }
                    className="flex h-full min-w-0 items-center gap-1.5 px-2 disabled:opacity-45"
                  >
                    {active ? (
                      <span
                        aria-hidden
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
                      />
                    ) : null}
                    <span className="truncate">{label}</span>
                  </button>
                  <button
                    type="button"
                    disabled={projectsNavLocked}
                    title={`Fechar ${label}`}
                    aria-label={`Fechar ${label}`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onCloseProjectTab(slug);
                    }}
                    className="flex h-full w-6 shrink-0 items-center justify-center text-fg-muted opacity-0 transition hover:bg-danger/10 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-45"
                  >
                    <CloseIcon />
                  </button>
                </div>
              );
            })
          )}
        </div>
        <button
          type="button"
          disabled={projectsNavLocked}
          onClick={openProjectBootstrap}
          title="Abrir ou adicionar projeto"
          aria-label="Abrir ou adicionar projeto"
          aria-pressed={showProjectBootstrap}
          className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-semibold text-fg transition disabled:opacity-45 ${
            showProjectBootstrap
              ? "border-accent bg-accent-soft text-accent"
              : "border-line-strong bg-subtle hover:border-accent hover:bg-accent-soft hover:text-accent"
          }`}
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M8 3.5v9M3.5 8h9" />
          </svg>
        </button>
      </div>

      <div className="desk-no-drag ml-auto flex h-full shrink-0 items-center gap-1.5 pl-1">
        {attentionCount > 0 ? (
          <span className="ui-badge bg-warning/12 text-warning">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warning" />
            {attentionCount}
            <span className="hidden sm:inline"> aguardando você</span>
          </span>
        ) : null}
        {runningCount > 0 ? (
          <span className="ui-badge bg-accent-soft text-accent">
            <span
              aria-hidden
              className="run-pulse h-1.5 w-1.5 rounded-full bg-accent"
            />
            {runningCount}
            <span className="hidden sm:inline"> em execução</span>
          </span>
        ) : null}
        <button
          type="button"
          onClick={openSettings}
          aria-label="Configurações"
          title="Configurações"
          className="ui-icon-btn"
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6.7 1.9h2.6l.3 1.2a4.8 4.8 0 0 1 1.1.6l1.2-.5 1.3 1.3-.5 1.2c.3.3.5.7.6 1.1l1.2.3v2.6l-1.2.3a4.8 4.8 0 0 1-.6 1.1l.5 1.2-1.3 1.3-1.2-.5a4.8 4.8 0 0 1-1.1.6l-.3 1.2H6.7l-.3-1.2a4.8 4.8 0 0 1-1.1-.6l-1.2.5L2.8 11l.5-1.2a4.8 4.8 0 0 1-.6-1.1L1.5 8.4V5.8l1.2-.3c.1-.4.3-.8.6-1.1l-.5-1.2L4.1 1.9l1.2.5c.3-.2.7-.5 1.1-.6l.3-1.2Z" />
  <circle cx="8" cy="8" r="2.1" />
          </svg>
        </button>
        <ThemeToggle />
        <WindowChrome />
      </div>
    </div>

    {/* Branch + ferramentas do agente */}
    <div className="desk-no-drag flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 sm:px-4">
      {deskBooting ? (
        <>
          <SkeletonPill className="h-8 w-24" />
          <SkeletonPill className="h-8 w-28" />
          <SkeletonPill className="h-8 w-32" />
          <SkeletonPill className="h-8 w-20" />
        </>
      ) : (
        <>
          {session?.active && session.activeProjectSlug ? (
            <BranchPicker
              currentBranch={session.activeBranch}
              disabled={deskLocked || Boolean(branchLockedReason)}
              disabledReason={branchLockedReason}
              onChange={onBranchChange}
            />
          ) : null}
          {session?.active && session.activeProjectSlug ? (
            <span
              aria-hidden
              className="ui-divider-v mx-0.5 hidden sm:block"
            />
          ) : null}
          <RoutingModePicker
            mode={routingMode}
            preference={routingPreference}
            disabled={deskLocked}
            onChange={onRoutingChange}
          />
          {agentBackends.length > 0 ? (
            <ProviderPicker
              backends={agentBackends}
              selectedId={effectiveProvider}
              disabled={deskLocked || routingMode === "smart"}
              refreshing={agentBackendsRefreshing}
              onChange={onProviderChange}
              onRefresh={onRefreshBackends}
              onLogin={onAgentLogin}
            />
          ) : null}
          {showModelPicker ? (
            <ModelPicker
              models={agentModels}
              selection={modelSelection}
              disabled={deskLocked || routingMode === "smart"}
              onChange={onModelChange}
              label="Modelos"
              provider={effectiveProvider}
              locked={routingMode === "smart"}
              onRefresh={onRefreshModels}
            />
          ) : null}
          <span aria-hidden className="ui-divider-v mx-0.5 hidden sm:block" />
          <GitTerminalPanel
            enabled={deskToolingEnabled}
            disabled={deskLocked}
            projectLabel={deskProjectLabel}
            onOpenConflict={onOpenConflict}
          />
          <ProjectToolingPanel
            enabled={deskToolingEnabled}
            disabled={deskLocked}
            projectLabel={deskProjectLabel}
          />
          <AccountUsageMenu />
        </>
      )}
      <p
        className="flex min-w-0 basis-full items-center gap-2 pt-0.5 text-[13px] text-fg-muted md:ml-auto md:max-w-[42%] md:basis-auto md:pt-0"
        aria-live="polite"
        title={stageHint}
      >
        <span
          aria-hidden
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
        />
        <span className="truncate">{stageHint}</span>
      </p>
    </div>

    {error && (
      <div className="border-t border-line px-3 py-2 sm:px-4">
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger"
        >
          <StatusOrb state="error" tone="destructive" size={20} />
          <span className="min-w-0 break-words">{error}</span>
        </p>
      </div>
    )}
  </header>
  );
});
