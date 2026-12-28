import { useEffect, useMemo, useState } from "react";
import type {
  AgentBackendId,
  BuildCapability,
  BuildGoal,
  BuildMilestone,
  BuildStep,
  BuildStepStatus,
} from "@/lib/api";
import {
  STAGE_LUCIDE_ICONS,
  type LucideIconPayload,
} from "./lucide-icon-data";
import {
  WorkTreeWheel,
  WORK_TREE_ICONS,
  type WorkTreeItem,
  type WorkTreeStatus,
} from "./work-tree-wheel";

type PlanStatus =
  | "completed"
  | "in-progress"
  | "pending"
  | "need-help"
  | "failed";

type PlanSubtask = {
  id: string;
  title: string;
  description: string;
  status: PlanStatus;
  tools: string[];
  orderId: string | null;
  highImpact: boolean;
  limitsSummary: string | null;
};

type PlanTask = {
  id: string;
  title: string;
  description: string;
  status: PlanStatus;
  dependencies: string[];
  subtasks: PlanSubtask[];
  orderId: string | null;
  kind: "milestone" | "step";
};

const STATUS_LABEL: Record<PlanStatus, string> = {
  completed: "feito",
  "in-progress": "rodando",
  pending: "pendente",
  "need-help": "precisa do seu ok",
  failed: "falhou",
};

const CAPABILITY_LABEL: Record<BuildCapability, string> = {
  code: "código",
  review: "revisão",
  tests: "testes",
  ui: "interface",
  docs: "docs",
  research: "pesquisa",
  git: "git",
};

const PROVIDER_LABEL: Record<AgentBackendId, string> = {
  cursor: "Cursor",
  antigravity: "Antigravity",
  "claude-code": "Claude Code",
  codex: "Codex",
  ollama: "Ollama",
};

function resolveTint(status: PlanStatus): string {
  if (typeof document === "undefined") {
    const fallback: Record<PlanStatus, string> = {
      completed: "#3dd68c",
      "in-progress": "#70b8ff",
      pending: "#a8adb6",
      "need-help": "#ffca16",
      failed: "#ff9592",
    };
    return fallback[status];
  }
  const root = document.documentElement;
  const s = getComputedStyle(root);
  const v = (name: string, fb: string) => s.getPropertyValue(name).trim() || fb;
  switch (status) {
    case "completed":
      return v("--success", "#3dd68c");
    case "in-progress":
      return v("--accent", "#70b8ff");
    case "need-help":
      return v("--warning", "#ffca16");
    case "failed":
      return v("--danger", "#ff9592");
    default:
      return v("--fg-muted", "#a8adb6");
  }
}

function toWheelStatus(status: PlanStatus): WorkTreeStatus {
  if (status === "in-progress") return "running";
  if (status === "completed") return "completed";
  if (status === "need-help") return "need-help";
  if (status === "failed") return "failed";
  return "pending";
}

function stageIconForTitle(title: string, index: number): LucideIconPayload {
  const t = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/conce|ideia|idea/.test(t)) return STAGE_LUCIDE_ICONS[0];
  if (/defin/.test(t)) return STAGE_LUCIDE_ICONS[1];
  if (/regra/.test(t)) return STAGE_LUCIDE_ICONS[2];
  if (/pensa|pesquisa/.test(t)) return STAGE_LUCIDE_ICONS[3];
  if (/negocio|mvp/.test(t)) return STAGE_LUCIDE_ICONS[4];
  if (/implem|codigo|code/.test(t)) return STAGE_LUCIDE_ICONS[5];
  if (/teste/.test(t)) return STAGE_LUCIDE_ICONS[6];
  if (/produ|deploy|lanc/.test(t)) return STAGE_LUCIDE_ICONS[7];
  if (/pos|pos-/.test(t)) return STAGE_LUCIDE_ICONS[8];
  return STAGE_LUCIDE_ICONS[index % STAGE_LUCIDE_ICONS.length];
}

function statusIcon(status: WorkTreeStatus, stageIcon: LucideIconPayload) {
  if (status === "completed") return WORK_TREE_ICONS.done;
  if (status === "failed") return WORK_TREE_ICONS.fail;
  if (status === "need-help") return WORK_TREE_ICONS.help;
  if (status === "running") return WORK_TREE_ICONS.running;
  return stageIcon;
}

function stepToPlanStatus(status: BuildStepStatus): PlanStatus {
  switch (status) {
    case "done":
      return "completed";
    case "running":
      return "in-progress";
    case "needs_confirmation":
      return "need-help";
    case "failed":
      return "failed";
    default:
      return "pending";
  }
}

function milestoneToPlanStatus(
  milestone: BuildMilestone,
  children: BuildStep[],
): PlanStatus {
  if (milestone.status === "done") return "completed";
  if (milestone.status === "failed") return "failed";
  if (children.some((s) => s.status === "failed")) return "failed";
  if (children.some((s) => s.status === "needs_confirmation")) return "need-help";
  if (children.some((s) => s.status === "running")) return "in-progress";
  if (children.length > 0 && children.every((s) => s.status === "done")) {
    return "completed";
  }
  if (children.some((s) => s.status === "done" || s.status === "running")) {
    return "in-progress";
  }
  return "pending";
}

function stepTools(step: BuildStep): string[] {
  const tools = [CAPABILITY_LABEL[step.capability]];
  const provider = step.routing?.provider;
  if (provider) tools.push(PROVIDER_LABEL[provider]);
  if (step.highImpact) tools.push("alto impacto");
  return tools;
}

function toSubtask(step: BuildStep): PlanSubtask {
  return {
    id: step.id,
    title: `${step.index}. ${step.title}`,
    description: step.effectSummary || step.instruction,
    status: stepToPlanStatus(step.status),
    tools: stepTools(step),
    orderId: step.orderIds.at(-1) ?? null,
    highImpact: step.highImpact,
    limitsSummary: step.limitsSummary,
  };
}

/**
 * Com marcos: marco = etapa-pai, passos ligados = sub-planos.
 * Sem marcos: cada passo é etapa com detalhe expansível (efeito + capacidade).
 */
export function goalToPlanTasks(goal: BuildGoal): PlanTask[] {
  if (goal.milestones.length === 0) {
    return goal.steps.map((step, index) => {
      const prev = goal.steps[index - 1];
      return {
        id: step.id,
        title: step.title,
        description: step.effectSummary || step.instruction,
        status: stepToPlanStatus(step.status),
        dependencies: prev ? [String(prev.index)] : [],
        subtasks: [
          {
            id: `${step.id}-detail`,
            title: "O que vai acontecer",
            description: step.effectSummary || step.instruction,
            status: stepToPlanStatus(step.status),
            tools: stepTools(step),
            orderId: step.orderIds.at(-1) ?? null,
            highImpact: step.highImpact,
            limitsSummary: step.limitsSummary,
          },
        ],
        orderId: step.orderIds.at(-1) ?? null,
        kind: "step" as const,
      };
    });
  }

  const used = new Set<string>();
  const tasks: PlanTask[] = [];

  goal.milestones.forEach((milestone, index) => {
    const children = goal.steps.filter((s) =>
      s.milestoneIds.includes(milestone.id),
    );
    children.forEach((s) => used.add(s.id));
    const prevId = index > 0 ? goal.milestones[index - 1]?.id : undefined;
    tasks.push({
      id: milestone.id,
      title: milestone.label,
      description: milestone.evidence ?? "Marco do plano",
      status: milestoneToPlanStatus(milestone, children),
      dependencies: prevId ? [prevId] : [],
      subtasks: children.map(toSubtask),
      orderId:
        children.find((s) => s.orderIds.length > 0)?.orderIds.at(-1) ?? null,
      kind: "milestone",
    });
  });

  const orphans = goal.steps.filter((s) => !used.has(s.id));
  orphans.forEach((step, index) => {
    const prev = orphans[index - 1];
    tasks.push({
      id: step.id,
      title: step.title,
      description: step.effectSummary || step.instruction,
      status: stepToPlanStatus(step.status),
      dependencies: prev ? [prev.id] : [],
      subtasks: [
        {
          id: `${step.id}-detail`,
          title: "O que vai acontecer",
          description: step.effectSummary || step.instruction,
          status: stepToPlanStatus(step.status),
          tools: stepTools(step),
          orderId: step.orderIds.at(-1) ?? null,
          highImpact: step.highImpact,
          limitsSummary: step.limitsSummary,
        },
      ],
      orderId: step.orderIds.at(-1) ?? null,
      kind: "step",
    });
  });

  return tasks;
}

function pickFocusIndex(tasks: PlanTask[]): number {
  const live = tasks.findIndex(
    (t) =>
      t.status === "in-progress" ||
      t.status === "need-help" ||
      t.subtasks.some(
        (s) => s.status === "in-progress" || s.status === "need-help",
      ),
  );
  if (live >= 0) return live;
  const pending = tasks.findIndex((t) => t.status === "pending");
  if (pending >= 0) return pending;
  return 0;
}

function shortTitle(title: string, max = 18): string {
  const t = title.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

export function BuildPlanTree({ goal }: { goal: BuildGoal }) {
  const tasks = useMemo(() => goalToPlanTasks(goal), [goal]);
  const [activeIndex, setActiveIndex] = useState(() => pickFocusIndex(tasks));

  useEffect(() => {
    setActiveIndex(pickFocusIndex(goalToPlanTasks(goal)));
  }, [goal]);

  const wheelItems: WorkTreeItem[] = useMemo(
    () =>
      tasks.map((task, index) => {
        const status = toWheelStatus(task.status);
        const stageIcon = stageIconForTitle(task.title, index);
        return {
          label: task.title,
          status,
          icon: statusIcon(status, stageIcon),
          tint: resolveTint(task.status),
        };
      }),
    [tasks],
  );

  const focused = tasks[activeIndex] ?? tasks[0] ?? null;
  const doneCount = tasks.filter((t) => t.status === "completed").length;
  const reviewing = goal.status === "awaiting_plan_confirmation";

  return (
    <section className="flex min-h-0 flex-col" aria-label="Plano">
      <div className="overflow-hidden rounded-[var(--glass-radius)] border border-line bg-surface/40 shadow-card">
        {tasks.length > 0 ? (
          <WorkTreeWheel
            items={wheelItems}
            active={activeIndex}
            onActiveChange={setActiveIndex}
            autoplay={false}
            hubLabel={goal.projectSlug}
            eyebrow="ÁRVORE DE TRABALHO"
            title={focused ? shortTitle(focused.title, 28) : goal.title}
            subtitle={
              reviewing
                ? `Revise o plano · ${doneCount}/${tasks.length} · nada roda até confirmar`
                : focused
                  ? `${STATUS_LABEL[focused.status]} · ${doneCount}/${tasks.length} feitos`
                  : undefined
            }
            className="mx-auto aspect-[939/698] w-full max-w-4xl max-h-[min(58vh,32rem)] min-h-[18rem]"
          />
        ) : (
          <p className="px-4 py-8 text-center text-sm text-fg-muted">
            Nenhuma etapa neste plano.
          </p>
        )}
      </div>
    </section>
  );
}
