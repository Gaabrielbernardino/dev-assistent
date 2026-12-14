import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  Code2,
  DraftingCompass,
  Eye,
  FileText,
  FlaskConical,
  GitBranch,
  LayoutTemplate,
  Search,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type {
  BuildCapability,
  BuildGoal,
  BuildRecipe,
  BuildStep,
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

const EXAMPLES = [
  "Quero um app de tarefas com login",
  "Quero uma landing para o meu café",
  "Quero um painel de vendas com gráficos",
];

function ago(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.round(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}

function isOpen(goal: BuildGoal) {
  return goal.status === "awaiting_plan_confirmation" || goal.status === "active";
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

function InsetBox({
  icon,
  label,
  children,
  footnote,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  footnote?: string | null;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface/70 px-3.5 py-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-fg-muted">
        {icon}
        {label}
      </p>
      {children}
      {footnote ? (
        <p className="mt-2.5 text-xs leading-relaxed text-fg-muted">{footnote}</p>
      ) : null}
    </div>
  );
}

function StepCards({
  goal,
  busy,
  onOpenOrder,
}: {
  goal: BuildGoal;
  busy?: boolean;
  onOpenOrder: (orderId: string) => void;
}) {
  const actionable = goal.steps.filter(
    (s) =>
      s.status === "needs_confirmation" ||
      s.status === "failed" ||
      s.status === "running",
  );
  // C24: passos que compartilham o mesma solicitação (alto impacto agrupado) viram um card.
  const cards: BuildStep[][] = [];
  const seenOrders = new Set<string>();
  for (const s of actionable) {
    const orderId = s.orderIds.at(-1);
    if (orderId) {
      if (seenOrders.has(orderId)) continue;
      seenOrders.add(orderId);
      cards.push(actionable.filter((other) => other.orderIds.at(-1) === orderId));
    } else {
      cards.push([s]);
    }
  }
  return (
    <>
      {cards.map((group) => {
        const s = group[0];
        const orderId = s.orderIds.at(-1);
        const crumb: Record<string, [string, "warning" | "danger" | "accent"]> = {
          needs_confirmation: ["precisa do seu ok", "warning"],
          failed: ["falhou", "danger"],
          running: ["rodando agora", "accent"],
        };
        const [label, tone] = crumb[s.status];
        const title =
          group.length > 1
            ? `Passos ${group.map((item) => item.index).join(" · ")} · alto impacto`
            : `Passo ${s.index} · ${s.title}`;
        return (
          <ActionCard
            key={orderId ?? s.id}
            icon={<StepIcon capability={s.capability} />}
            title={title}
            meta={ago(goal.updatedAt)}
            crumb={[goal.projectSlug, label]}
            crumbTone={tone}
            actions={
              orderId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onOpenOrder(orderId)}
                  className={`ui-btn ui-btn-sm ${
                    s.status === "running" ? "ui-btn-secondary" : "ui-btn-primary"
                  }`}
                >
                  {s.status === "needs_confirmation"
                    ? "Revisar e confirmar"
                    : s.status === "failed"
                      ? "Ver falha"
                      : "Acompanhar"}
                  <ArrowUpRight size={14} aria-hidden />
                </button>
              ) : null
            }
          >
            <InsetBox
              icon={<CircleAlert size={13} aria-hidden />}
              label="O que vai acontecer"
              footnote={
                group.length > 1
                  ? "Recusar cancela o grupo inteiro."
                  : s.limitsSummary
              }
            >
              {group.length > 1 ? (
                <ol className="space-y-1.5">
                  {group.map((item) => (
                    <li key={item.id} className="flex gap-2.5 text-sm leading-snug">
                      <span className="w-4 shrink-0 text-right tabular-nums text-fg-muted">
                        {item.index}
                      </span>
                      <span className="text-fg">{item.effectSummary}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm leading-relaxed text-fg">{s.effectSummary}</p>
              )}
            </InsetBox>
          </ActionCard>
        );
      })}
    </>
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
  onOpenOrder,
  onPickExample,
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
  onOpenOrder: (orderId: string) => void;
  onPickExample: (text: string) => void;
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
  const goal =
    pendingBuildUtterance || showStart
      ? null
      : (all.find((g) => g.id === selectedId) ??
        all.find((g) => g.id === focusGoalId) ??
        all.find(isOpen) ??
        null);
  const others = all.filter((g) => g.id !== goal?.id).slice(0, 6);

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
          <div className="mx-auto flex w-full max-w-5xl flex-col px-8 pb-40 pt-14 sm:px-12 lg:px-16 animate-[rise_420ms_cubic-bezier(0.16,1,0.3,1)_both]">
            <header className="min-w-0 max-w-3xl">
              {pendingBuildUtterance ? (
                <>
                  <p className="text-xs text-fg-muted">
                    Solicitação em {projectLabel} — resposta no campo abaixo
                  </p>
                  <h1 className="mt-2 text-[2rem] font-light leading-[1.1] tracking-[-0.03em] text-fg text-balance sm:text-[2.35rem]">
                    {pendingBuildUtterance}
                  </h1>
                </>
              ) : (
                <>
                  <h1 className="text-[2.5rem] font-light leading-[1.05] tracking-[-0.03em] text-fg text-balance sm:text-[2.85rem]">
                    O que vamos construir
                    <span className="block text-fg-muted">
                      em {projectLabel}?
                    </span>
                  </h1>
                  <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-fg-muted">
                    Descreva o resultado no campo abaixo. Eu pergunto ali mesmo
                    como organizar as etapas antes de montar o plano.
                  </p>
                </>
              )}
            </header>

            {!pendingBuildUtterance ? (
              loading && !goals ? (
                <p className="mt-10 text-xs text-fg-muted">Carregando…</p>
              ) : (
                <div className="mt-8 space-y-3">
                  <ul className="flex flex-wrap gap-2" aria-label="Exemplos">
                    {EXAMPLES.map((text) => (
                      <li key={text}>
                        <button
                          type="button"
                          onClick={() => onPickExample(text)}
                          className="rounded-full border border-line bg-transparent px-3.5 py-1.5 text-left text-[13px] leading-snug text-fg-muted transition-[color,border-color,background-color] hover:border-line-strong hover:bg-surface hover:text-fg"
                        >
                          {text}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            ) : null}

            {!pendingBuildUtterance ? (
              <RecipeList
                recipes={recipes}
                busy={busy}
                onApply={onApplyRecipe}
              />
            ) : null}

            {!pendingBuildUtterance && others.length > 0 ? (
              <PastGoals goals={others} onSelect={openGoal} />
            ) : null}
          </div>
        ) : (
          <div
            className={`mx-auto grid w-full max-w-5xl gap-x-10 gap-y-6 px-8 pb-36 pt-8 sm:px-12 lg:px-16 ${
              goal.status === "awaiting_plan_confirmation"
                ? ""
                : "lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]"
            }`}
          >
            <div className="min-w-0 lg:col-span-full">
              <div className="mb-4 flex flex-wrap items-center gap-2">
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
              </div>

              <h1 className="text-lg font-medium leading-snug tracking-[-0.02em] text-fg text-balance sm:text-xl">
                {goal.title}
                <span className="font-normal text-fg-muted">
                  {" "}
                  · {goal.projectSlug}
                </span>
              </h1>
              <p className="mt-1.5 max-w-[56ch] text-[13px] leading-relaxed text-fg-muted">
                {goal.status === "awaiting_plan_confirmation"
                  ? `${summaryLine(goal)} Responda no campo abaixo.`
                  : summaryLine(goal)}
              </p>
            </div>

            <div className="min-w-0">
              <BuildPlanTree goal={goal} onOpenOrder={onOpenOrder} />
            </div>

            {goal.status !== "awaiting_plan_confirmation" ? (
              <aside className="min-w-0 space-y-4 lg:sticky lg:top-6 lg:self-start">
                {goal.status === "active" ? (
                  <>
                    <StepCards
                      goal={goal}
                      busy={busy}
                      onOpenOrder={onOpenOrder}
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancel(goal)}
                        className="ui-btn ui-btn-ghost ui-btn-sm"
                      >
                        Cancelar objetivo
                      </button>
                    </div>
                  </>
                ) : null}

                {goal.status === "active" &&
                goal.stageSuggestion &&
                onAcceptStageSuggestion ? (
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
                ) : null}

                {goal.status === "completed" ? (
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
                ) : null}

                {goal.status === "cancelled" ? (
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
                ) : null}
              </aside>
            ) : null}
          </div>
        )}
      </div>
      {composer}
    </div>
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
  if (recipes.length === 0) return null;
  const visible = showAll ? recipes : recipes.slice(0, 3);
  const hidden = Math.max(0, recipes.length - visible.length);

  return (
    <section className="mt-14" aria-labelledby="build-recipes">
      <h2
        id="build-recipes"
        className="text-xs font-medium uppercase tracking-[0.06em] text-fg-muted"
      >
        Modelos
      </h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((recipe) => (
          <li key={recipe.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onApply(recipe.id)}
              title={recipe.description}
              className="flex h-full w-full flex-col items-start gap-2.5 rounded-[var(--glass-radius-sm)] border border-line bg-surface/40 px-4 py-4 text-left transition-[background-color,border-color] hover:border-line-strong hover:bg-surface disabled:opacity-45"
            >
              <StepIcon capability={recipe.steps[0]?.capability ?? "code"} />
              <span className="text-sm leading-snug text-fg">{recipe.title}</span>
              <span className="line-clamp-2 text-[13px] leading-relaxed text-fg-muted">
                {recipe.description}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-3 text-xs text-fg-muted transition-colors hover:text-fg"
        >
          Mais {hidden} {hidden === 1 ? "modelo" : "modelos"}
        </button>
      ) : null}
      {showAll && recipes.length > 3 ? (
        <button
          type="button"
          onClick={() => setShowAll(false)}
          className="mt-3 text-xs text-fg-muted transition-colors hover:text-fg"
        >
          Mostrar menos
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
  const label: Record<BuildGoal["status"], string> = {
    awaiting_plan_confirmation: "aguardando ok",
    active: "em andamento",
    completed: "concluído",
    cancelled: "cancelado",
  };
  // Só reabrir planos que ainda valem a pena ver; cancelados recentes poluem.
  const useful = goals.filter((g) => g.status !== "cancelled").slice(0, 4);
  if (useful.length === 0) return null;

  return (
    <section className="mt-12" aria-labelledby="build-recents">
      <h2
        id="build-recents"
        className="text-xs font-medium uppercase tracking-[0.06em] text-fg-muted"
      >
        Recentes
      </h2>
      <ul className="mt-2 space-y-0.5">
        {useful.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => onSelect(g.id)}
              className="flex w-full items-center justify-between gap-3 rounded-md px-1 py-1.5 text-left text-[13px] transition-colors hover:bg-surface"
            >
              <span className="min-w-0 truncate text-fg">{g.title}</span>
              <span className="shrink-0 text-xs text-fg-muted">
                {label[g.status]} · {ago(g.updatedAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
