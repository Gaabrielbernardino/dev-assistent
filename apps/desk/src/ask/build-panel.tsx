import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  DraftingCompass,
  Eye,
  FileText,
  FlaskConical,
  FolderGit2,
  GitBranch,
  LayoutTemplate,
  LoaderCircle,
  Search,
  ShieldCheck,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type {
  BuildCapability,
  BuildGoal,
  BuildRecipe,
} from "@/lib/api";
import { BuildPlanTree } from "./build-plan-tree";

const CAPABILITY: Record<BuildCapability, { label: string; icon: LucideIcon }> = {
  code: { label: "Código", icon: Code2 },
  review: { label: "Revisão", icon: Eye },
  tests: { label: "Testes", icon: FlaskConical },
  ui: { label: "Interface", icon: LayoutTemplate },
  docs: { label: "Docs", icon: FileText },
  research: { label: "Pesquisa", icon: Search },
  git: { label: "Git", icon: GitBranch },
};

function ago(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.round(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}

function summaryLine(goal: BuildGoal): string {
  const total = goal.steps.length;
  if (goal.status === "awaiting_plan_confirmation") {
    return goal.recipeId
      ? `Receita com ${total} ${total === 1 ? "passo" : "passos"}. Nada roda até você confirmar.`
      : `Montei um plano com ${total} passos. Nada roda até você confirmar.`;
  }
  if (goal.status === "completed") return `Os ${total} passos foram concluídos.`;
  if (goal.status === "cancelled") return "Objetivo cancelado. Nada mais vai rodar.";
  const done = goal.steps.filter((s) => s.status === "done").length;
  const needs = goal.steps.filter(
    (s) => s.status === "needs_confirmation" || s.status === "failed",
  ).length;
  const base = `${done} de ${total} passos feitos.`;
  return needs > 0
    ? `${base} ${needs === 1 ? "Um precisa" : `${needs} precisam`} de você.`
    : base;
}

function StepIcon({ capability }: { capability: BuildCapability }) {
  const Icon = CAPABILITY[capability].icon;
  return (
    <span
      aria-hidden
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted shadow-card"
    >
      <Icon size={14} strokeWidth={1.75} />
    </span>
  );
}

/** Card de ação no estilo “precisa de você”: título, trilha, conteúdo e ações. */
function ActionCard({
  icon,
  title,
  meta,
  crumb,
  crumbTone = "muted",
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  meta?: string;
  crumb: [string, string];
  crumbTone?: "muted" | "warning" | "danger" | "accent" | "success";
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const tone = {
    muted: "text-fg-muted",
    warning: "text-warning",
    danger: "text-danger",
    accent: "text-accent",
    success: "text-success",
  }[crumbTone];
  return (
    <article className="ui-card overflow-hidden">
      <header className="ui-card-header bg-subtle/60">
        <h3 className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-fg">
          {icon}
          <span className="truncate">{title}</span>
        </h3>
        {meta ? (
          <span className="shrink-0 text-xs tabular-nums text-fg-muted">{meta}</span>
        ) : null}
      </header>
      <div className="space-y-3 px-4 py-3.5">
        <p className="flex items-center gap-1.5 text-[13px]">
          <span className="font-medium text-fg">{crumb[0]}</span>
          <span aria-hidden className="text-fg-muted">
            ›
          </span>
          <span className={tone}>{crumb[1]}</span>
        </p>
        {children}
        {actions ? <div className="flex flex-wrap gap-1.5 pt-0.5">{actions}</div> : null}
      </div>
    </article>
  );
}

function isCancellablePlan(goal: BuildGoal): boolean {
  return (
    goal.status === "active" || goal.status === "awaiting_plan_confirmation"
  );
}

export function BuildView({
  goals,
  focusGoalId,
  loading,
  projectLabel,
  busy,
  composer,
  onCancel,
  onCancelAll,
  onAcceptStageSuggestion,
  recipes,
  onApplyRecipe,
  pendingBuildUtterance,
}: {
  recipes: BuildRecipe[];
  onApplyRecipe: (recipeId: string) => void;
  goals: BuildGoal[] | null;
  focusGoalId?: string | null;
  loading?: boolean;
  projectLabel: string;
  busy?: boolean;
  composer: ReactNode;
  onCancel: (goal: BuildGoal) => void;
  /** Cancela todos os planos abertos (ativos / aguardando confirmação). */
  onCancelAll?: () => void;
  onAcceptStageSuggestion?: (goal: BuildGoal) => void;
  /** Solicitação digitado; plano só depois da escolha de metodologia no composer. */
  pendingBuildUtterance?: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Usuário pediu a tela inicial (receitas/sugestões) sem fechar o objetivo. */
  const [showStart, setShowStart] = useState(false);
  useEffect(() => {
    if (focusGoalId && !pendingBuildUtterance) {
      setSelectedId(null);
      setShowStart(false);
    }
  }, [focusGoalId, pendingBuildUtterance]);
  useEffect(() => {
    if (pendingBuildUtterance) setShowStart(true);
  }, [pendingBuildUtterance]);
  const all = goals ?? [];
  // Só mostra etapas com foco explícito (plano novo / retomado) — não auto-abre objetivo órfão.
  const goal =
    pendingBuildUtterance || showStart
      ? null
      : (all.find((g) => g.id === selectedId) ??
        all.find((g) => g.id === focusGoalId) ??
        null);
  const welcomeOnly = !goal && !pendingBuildUtterance;
  const others = all.filter((g) => g.id !== goal?.id).slice(0, 6);
  const openPlans = all.filter(isCancellablePlan);
  const canCancelAll = Boolean(onCancelAll) && openPlans.length > 0;

  function openGoal(id: string) {
    setShowStart(false);
    setSelectedId(id);
  }

  function backToStart() {
    setShowStart(true);
    setSelectedId(null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!goal ? (
          <div className="mx-auto flex w-full max-w-7xl flex-col px-8 pb-6 pt-[clamp(1.25rem,5vh,3.5rem)] sm:px-12 lg:px-16 motion-safe:animate-[rise_420ms_cubic-bezier(0.16,1,0.3,1)_both]">
            <header className="min-w-0">
              {pendingBuildUtterance ? (
                <>
                  <ProjectChip label={projectLabel} />
                  <h1 className="mt-4 text-2xl font-medium leading-tight tracking-[-0.02em] text-fg text-balance sm:text-[1.75rem]">
                    {pendingBuildUtterance}
                  </h1>
                  <p
                    role="status"
                    className="mt-3 flex items-center gap-2 text-sm text-fg-muted"
                  >
                    <span aria-hidden className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-accent/60 motion-safe:animate-ping" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                    </span>
                    Aguardando sua escolha de como organizar as etapas — responda
                    no campo abaixo.
                  </p>
                </>
              ) : (
                <>
                  <ProjectChip label={projectLabel} />
                  <h1 className="mt-4 text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-fg text-balance sm:text-[2.25rem]">
                    {welcomeOnly ? "Bem-vindo" : "O que vamos construir"}
                    <span className="block font-normal text-fg-muted">
                      {welcomeOnly ? `a ${projectLabel}` : `em ${projectLabel}?`}
                    </span>
                  </h1>
                  <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted sm:text-[15px]">
                    {welcomeOnly
                      ? "Descreva o que quer construir no campo abaixo ou parta de um modelo."
                      : "Descreva o resultado no campo abaixo ou parta de um modelo. Antes de montar o plano, eu pergunto como organizar as etapas."}
                  </p>
                  <HowItWorks />
                </>
              )}
            </header>

            {!pendingBuildUtterance && loading && !goals && recipes.length === 0 ? (
              <RecipeSkeleton />
            ) : null}

            {!pendingBuildUtterance ? (
              <RecipeList
                recipes={recipes}
                busy={busy}
                onApply={onApplyRecipe}
              />
            ) : null}

            {canCancelAll && !pendingBuildUtterance ? (
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCancelAll?.()}
                  className="ui-btn ui-btn-ghost ui-btn-sm text-danger hover:text-danger"
                >
                  Cancelar todos os planos
                  {openPlans.length > 1 ? ` (${openPlans.length})` : ""}
                </button>
                <span className="text-xs text-fg-muted">
                  Encerra objetivos ativos e planos aguardando confirmação neste
                  projeto.
                </span>
              </div>
            ) : null}

            {!pendingBuildUtterance && others.length > 0 ? (
              <PastGoals goals={others} onSelect={openGoal} />
            ) : null}
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-7xl gap-y-3 px-8 pb-6 pt-4 sm:px-12 lg:px-16">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 lg:col-span-full">
              <button
                type="button"
                onClick={backToStart}
                className="ui-btn ui-btn-ghost ui-btn-sm"
              >
                ← Novo objetivo
              </button>
              {goal.recipeId ? (
                <span className="rounded-full border border-line bg-surface/60 px-2.5 py-0.5 text-[11px] text-fg-muted">
                  Receita · {goal.recipeId}
                </span>
              ) : null}
              <h1 className="min-w-0 flex-1 truncate text-sm font-medium tracking-[-0.02em] text-fg sm:text-base">
                {goal.title}
                <span className="font-normal text-fg-muted">
                  {" "}
                  · {goal.projectSlug}
                </span>
              </h1>
              <p className="w-full text-xs leading-snug text-fg-muted sm:w-auto sm:shrink-0">
                {goal.status === "awaiting_plan_confirmation"
                  ? `${summaryLine(goal)} Responda no campo abaixo.`
                  : summaryLine(goal)}
              </p>
            </div>

            <div className="min-w-0 lg:col-span-full">
              <BuildPlanTree goal={goal} />
            </div>

            {goal.status === "active" ||
            goal.status === "awaiting_plan_confirmation" ||
            canCancelAll ? (
              <div className="flex flex-wrap justify-end gap-2 lg:col-span-full">
                {canCancelAll ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancelAll?.()}
                    className="ui-btn ui-btn-ghost ui-btn-sm text-danger hover:text-danger"
                  >
                    Cancelar todos os planos
                    {openPlans.length > 1 ? ` (${openPlans.length})` : ""}
                  </button>
                ) : null}
                {goal.status === "active" ||
                goal.status === "awaiting_plan_confirmation" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancel(goal)}
                    className="ui-btn ui-btn-ghost ui-btn-sm"
                  >
                    Cancelar objetivo
                  </button>
                ) : null}
              </div>
            ) : null}

            {goal.status === "active" &&
            goal.stageSuggestion &&
            onAcceptStageSuggestion ? (
              <div className="lg:col-span-full lg:max-w-md lg:justify-self-end">
                <ActionCard
                  icon={
                    <span
                      aria-hidden
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-surface text-fg shadow-card"
                    >
                      <DraftingCompass size={14} strokeWidth={1.75} />
                    </span>
                  }
                  title={`Avançar para ${goal.stageSuggestion.label}?`}
                  crumb={[goal.projectSlug, "sugestão de etapa"]}
                  crumbTone="accent"
                  actions={
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAcceptStageSuggestion(goal)}
                      className="ui-btn ui-btn-primary ui-btn-sm"
                    >
                      Sim, ir para {goal.stageSuggestion.label}
                    </button>
                  }
                >
                  <p className="text-sm leading-relaxed text-fg-muted">
                    {goal.stageSuggestion.reason}
                  </p>
                </ActionCard>
              </div>
            ) : null}

            {goal.status === "completed" ? (
              <div className="lg:col-span-full lg:max-w-md">
                <ActionCard
                  icon={
                    <span
                      aria-hidden
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-success/40 bg-success/10 text-success"
                    >
                      <Check size={14} />
                    </span>
                  }
                  title="Objetivo concluído"
                  meta={ago(goal.updatedAt)}
                  crumb={[goal.projectSlug, "todos os passos feitos"]}
                  crumbTone="success"
                  actions={
                    <button
                      type="button"
                      onClick={backToStart}
                      className="ui-btn ui-btn-secondary ui-btn-sm"
                    >
                      Novo objetivo
                    </button>
                  }
                >
                  <p className="text-sm leading-relaxed text-fg-muted">
                    Revise as mudanças antes de fazer commit: nada foi enviado
                    ao repositório remoto.
                  </p>
                </ActionCard>
              </div>
            ) : null}

            {goal.status === "cancelled" ? (
              <div className="lg:col-span-full lg:max-w-md">
                <ActionCard
                  icon={
                    <span
                      aria-hidden
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted shadow-card"
                    >
                      <Undo2 size={14} strokeWidth={1.75} />
                    </span>
                  }
                  title="Objetivo cancelado"
                  meta={ago(goal.updatedAt)}
                  crumb={[goal.projectSlug, "nada mais vai rodar"]}
                  crumbTone="muted"
                  actions={
                    <button
                      type="button"
                      onClick={backToStart}
                      className="ui-btn ui-btn-primary ui-btn-sm"
                    >
                      Novo objetivo
                    </button>
                  }
                >
                  <p className="text-sm leading-relaxed text-fg-muted">
                    Este plano não avança. Comece outro objetivo ou escolha uma
                    receita.
                  </p>
                </ActionCard>
              </div>
            ) : null}
          </div>
        )}
      </div>
      {composer}
    </div>
  );
}

/** Com grid de 3 cols há espaço; só colapsa se passar de ~2 linhas. */
const RECIPES_COLLAPSED = 9;
const RECIPES_FILTER_THRESHOLD = 9;

function ProjectChip({ label }: { label: string }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface/50 py-1 pl-2 pr-2.5 text-xs text-fg-muted"
      title={label}
    >
      <FolderGit2 size={13} strokeWidth={1.75} aria-hidden />
      <span className="truncate font-medium text-fg">{label}</span>
      <span aria-hidden className="h-1 w-1 rounded-full bg-success" />
      <span className="shrink-0">mesa pronta</span>
    </span>
  );
}

/** Fluxo em 3 passos: deixa explícito que nada roda antes do “sim”. */
function HowItWorks() {
  const steps = [
    { n: 1, title: "Descreva", body: "Texto, anexo ou modelo" },
    { n: 2, title: "Revise o plano", body: "Etapas antes de rodar" },
    { n: 3, title: "Confirme", body: "Só começa após o seu sim" },
  ];
  return (
    <ol
      aria-label="Como funciona"
      className="mt-4 grid gap-2 sm:grid-cols-3 sm:gap-3"
    >
      {steps.map((step) => (
        <li key={step.n} className="flex items-center gap-2.5 text-left">
          <span
            aria-hidden
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-subtle font-mono text-[11px] font-semibold text-fg-muted"
          >
            {step.n}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block text-[13px] font-medium text-fg">
              {step.title}
            </span>
            <span className="block truncate text-xs text-fg-muted">
              {step.body}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function SectionHeading({
  id,
  children,
  count,
  aside,
}: {
  id: string;
  children: ReactNode;
  count?: number;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2
        id={id}
        className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.06em] text-fg-muted"
      >
        {children}
        {count != null ? (
          <span className="rounded-full bg-subtle px-1.5 py-px text-[10px] font-semibold tabular-nums normal-case tracking-normal">
            {count}
          </span>
        ) : null}
      </h2>
      {aside}
    </div>
  );
}

function RecipeSkeleton() {
  return (
    <div
      className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Carregando modelos"
    >
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-[7.5rem] rounded-xl border border-line bg-surface/30 motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}

function RecipeCard({
  recipe,
  disabled,
  applying,
  onApply,
}: {
  recipe: BuildRecipe;
  disabled?: boolean;
  applying: boolean;
  onApply: () => void;
}) {
  const capabilities = Array.from(
    new Set(recipe.steps.map((s) => s.capability)),
  ).slice(0, 4);
  const total = recipe.steps.length;
  const highImpact = recipe.steps.some((s) => s.highImpact);
  const lead = capabilities[0] ?? "code";

  return (
    <button
      type="button"
      disabled={disabled}
      aria-busy={applying || undefined}
      onClick={onApply}
      title={recipe.description}
      className="group flex h-full w-full flex-col gap-3 rounded-xl border border-line bg-surface/40 p-4 text-left transition-[background-color,border-color,transform] hover:border-line-strong hover:bg-surface focus-visible:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 enabled:active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="flex items-start gap-3">
        <StepIcon capability={lead} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium leading-snug text-fg">
              {recipe.title}
            </span>
            {recipe.origin === "methodology" ? (
              <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[10px] font-medium text-fg-muted">
                Metodologia
              </span>
            ) : null}
          </span>
          <span className="mt-1 line-clamp-2 block text-[13px] leading-relaxed text-fg-muted">
            {recipe.description}
          </span>
        </span>
        <span
          aria-hidden
          className="mt-0.5 shrink-0 text-fg-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          style={applying ? { opacity: 1 } : undefined}
        >
          {applying ? (
            <LoaderCircle size={15} className="motion-safe:animate-spin" />
          ) : (
            <ArrowUpRight size={15} />
          )}
        </span>
      </span>
      <span className="mt-auto flex items-center gap-2 border-t border-line pt-2.5 text-[11px] text-fg-muted">
        <span className="tabular-nums">
          {total} {total === 1 ? "passo" : "passos"}
        </span>
        <span aria-hidden className="h-0.5 w-0.5 rounded-full bg-fg-muted/60" />
        <span className="flex items-center gap-1.5">
          {capabilities.map((cap) => {
            const { icon: Icon, label } = CAPABILITY[cap];
            return (
              <span key={cap} title={label} className="flex items-center">
                <Icon size={12} strokeWidth={1.75} aria-hidden />
                <span className="sr-only">{label}</span>
              </span>
            );
          })}
        </span>
        {highImpact ? (
          <span className="ml-auto flex items-center gap-1 text-warning">
            <ShieldCheck size={12} aria-hidden />
            Pede seu ok
          </span>
        ) : null}
      </span>
    </button>
  );
}

function RecipeList({
  recipes,
  busy,
  onApply,
}: {
  recipes: BuildRecipe[];
  busy?: boolean;
  onApply: (recipeId: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const [applyingId, setApplyingId] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) setApplyingId(null);
  }, [busy]);

  if (recipes.length === 0) return null;

  const filterable = recipes.length > RECIPES_FILTER_THRESHOLD;
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? recipes.filter((r) =>
        [r.title, r.description, ...r.speakableAliases]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : recipes;
  // Ao buscar, mostra tudo o que casou; sem busca, respeita o colapso.
  const expanded = showAll || Boolean(needle);
  const visible = expanded ? matches : matches.slice(0, RECIPES_COLLAPSED);
  const hidden = matches.length - visible.length;

  return (
    <section className="mt-6" aria-labelledby="build-recipes">
      <SectionHeading
        id="build-recipes"
        count={recipes.length}
        aside={
          filterable ? (
            <label className="relative block w-44 sm:w-52">
              <span className="sr-only">Filtrar modelos</span>
              <Search
                size={13}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query) {
                    event.stopPropagation();
                    setQuery("");
                  }
                }}
                placeholder="Filtrar modelos"
                className="ui-field !h-8 !rounded-lg !pl-8 !pr-2 !text-xs"
              />
            </label>
          ) : null
        }
      >
        Modelos
      </SectionHeading>

      {visible.length > 0 ? (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((recipe) => (
            <li key={recipe.id}>
              <RecipeCard
                recipe={recipe}
                disabled={busy}
                applying={Boolean(busy) && applyingId === recipe.id}
                onApply={() => {
                  setApplyingId(recipe.id);
                  onApply(recipe.id);
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-fg-muted" role="status">
          Nenhum modelo para “{query.trim()}”.{" "}
          <button
            type="button"
            onClick={() => setQuery("")}
            className="text-fg underline underline-offset-2 hover:no-underline"
          >
            Limpar filtro
          </button>
        </p>
      )}

      {!needle && recipes.length > RECIPES_COLLAPSED ? (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="ui-btn ui-btn-ghost ui-btn-sm mt-2 -ml-2"
        >
          <ChevronDown
            size={14}
            aria-hidden
            className={`transition-transform ${showAll ? "rotate-180" : ""}`}
          />
          {showAll
            ? "Mostrar menos"
            : `Ver mais ${hidden} ${hidden === 1 ? "modelo" : "modelos"}`}
        </button>
      ) : null}
    </section>
  );
}

function PastGoals({
  goals,
  onSelect,
}: {
  goals: BuildGoal[];
  onSelect: (id: string) => void;
}) {
  const status: Record<BuildGoal["status"], { label: string; dot: string }> = {
    awaiting_plan_confirmation: { label: "aguardando ok", dot: "bg-warning" },
    active: { label: "em andamento", dot: "bg-accent" },
    completed: { label: "concluído", dot: "bg-success" },
    cancelled: { label: "cancelado", dot: "bg-fg-muted" },
  };
  // Cancelados e ativos órfãos (sem passo vivo) não entram em Recentes.
  const useful = goals
    .filter((g) => {
      if (g.status === "cancelled") return false;
      if (g.status !== "active") return true;
      return g.steps.some(
        (s) =>
          s.status === "pending" ||
          s.status === "running" ||
          s.status === "needs_confirmation",
      );
    })
    .slice(0, 4);
  if (useful.length === 0) return null;

  return (
    <section className="mt-10" aria-labelledby="build-recents">
      <SectionHeading id="build-recents">Recentes</SectionHeading>
      <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface/30">
        {useful.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => onSelect(g.id)}
              className="group flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
            >
              <span
                aria-hidden
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${status[g.status].dot}`}
              />
              <span className="min-w-0 flex-1 truncate text-fg">{g.title}</span>
              <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                {status[g.status].label} · {ago(g.updatedAt)}
              </span>
              <ChevronRight
                size={14}
                aria-hidden
                className="shrink-0 text-fg-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
