import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  CircleDotDashed,
  CircleX,
} from "lucide-react";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "framer-motion";
import type {
  AgentBackendId,
  BuildCapability,
  BuildGoal,
  BuildMilestone,
  BuildStep,
  BuildStepStatus,
} from "@/lib/api";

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
};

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
        title: `${step.index}. ${step.title}`,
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
      title: `${step.index}. ${step.title}`,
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

function StatusIcon({
  status,
  size = 18,
}: {
  status: PlanStatus;
  size?: number;
}) {
  if (status === "completed") {
    return <CheckCircle2 size={size} className="text-success" aria-hidden />;
  }
  if (status === "in-progress") {
    return <CircleDotDashed size={size} className="text-accent" aria-hidden />;
  }
  if (status === "need-help") {
    return <CircleAlert size={size} className="text-warning" aria-hidden />;
  }
  if (status === "failed") {
    return <CircleX size={size} className="text-danger" aria-hidden />;
  }
  return <Circle size={size} className="text-fg-muted" aria-hidden />;
}

function statusBadgeClass(status: PlanStatus): string {
  switch (status) {
    case "completed":
      return "bg-success/15 text-success";
    case "in-progress":
      return "bg-accent/15 text-accent";
    case "need-help":
      return "bg-warning/15 text-warning";
    case "failed":
      return "bg-danger/15 text-danger";
    default:
      return "bg-surface text-fg-muted border border-line";
  }
}

function dependencyLabel(
  depId: string,
  tasks: PlanTask[],
): string {
  const found = tasks.find((t) => t.id === depId);
  if (found) {
    const num = found.title.match(/^\d+/)?.[0];
    return num ?? String(tasks.indexOf(found) + 1);
  }
  return depId;
}

export function BuildPlanTree({
  goal,
  onOpenOrder,
}: {
  goal: BuildGoal;
  onOpenOrder: (orderId: string) => void;
}) {
  const tasks = useMemo(() => goalToPlanTasks(goal), [goal]);
  const prefersReducedMotion = useReducedMotion();

  const [expandedTasks, setExpandedTasks] = useState<string[]>([]);
  const [expandedSubtasks, setExpandedSubtasks] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    const next = goalToPlanTasks(goal);
    if (goal.status === "awaiting_plan_confirmation") {
      // Revisão do plano: abre todas as etapas com sub-planos.
      setExpandedTasks(next.filter((t) => t.subtasks.length > 0).map((t) => t.id));
    } else {
      const active = next.find(
        (t) =>
          t.status === "in-progress" ||
          t.status === "need-help" ||
          t.subtasks.some(
            (s) => s.status === "in-progress" || s.status === "need-help",
          ),
      );
      setExpandedTasks(active ? [active.id] : next[0] ? [next[0].id] : []);
    }
    setExpandedSubtasks({});
  }, [goal]);

  const ease = [0.2, 0.65, 0.3, 0.9] as const;

  function toggleTask(taskId: string) {
    setExpandedTasks((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId],
    );
  }

  function toggleSubtask(taskId: string, subtaskId: string) {
    const key = `${taskId}-${subtaskId}`;
    setExpandedSubtasks((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function openIfPossible(orderId: string | null) {
    if (orderId) onOpenOrder(orderId);
  }

  const doneCount = tasks.filter((t) => t.status === "completed").length;

  return (
    <section className="mt-2" aria-label="Plano">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium tracking-[-0.01em] text-fg">
          Etapas
        </h2>
        <span className="text-xs tabular-nums text-fg-muted">
          {doneCount} de {tasks.length}
        </span>
      </div>

      <motion.div
        className="overflow-hidden rounded-[var(--glass-radius)] border border-line bg-surface/50 shadow-card"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease }}
      >
        <LayoutGroup>
          <ul className="p-2 sm:p-3">
            {tasks.map((task, index) => {
              const isExpanded = expandedTasks.includes(task.id);
              const isCompleted = task.status === "completed";

              return (
                <motion.li
                  key={task.id}
                  className={index !== 0 ? "mt-0.5 border-t border-line/60 pt-0.5" : ""}
                  layout
                >
                  <div className="group flex items-center rounded-md px-2 py-1.5 transition-colors hover:bg-surface">
                    <button
                      type="button"
                      className="mr-2 flex shrink-0 items-center justify-center"
                      aria-label={STATUS_LABEL[task.status]}
                      onClick={() => openIfPossible(task.orderId)}
                    >
                      <AnimatePresence mode="wait">
                        <motion.span
                          key={task.status}
                          initial={
                            prefersReducedMotion
                              ? false
                              : { opacity: 0, scale: 0.85 }
                          }
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.85 }}
                          transition={{ duration: 0.18, ease }}
                          className="flex"
                        >
                          <StatusIcon status={task.status} size={18} />
                        </motion.span>
                      </AnimatePresence>
                    </button>

                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      onClick={() => toggleTask(task.id)}
                      aria-expanded={isExpanded}
                    >
                      <span
                        className={`min-w-0 flex-1 truncate text-sm ${
                          isCompleted
                            ? "text-fg-muted line-through"
                            : "text-fg"
                        }`}
                      >
                        {task.title}
                      </span>

                      <span className="flex shrink-0 items-center gap-1.5">
                        {task.dependencies.length > 0 ? (
                          <span className="flex gap-1">
                            {task.dependencies.map((dep) => (
                              <span
                                key={dep}
                                title={`Depende de ${dependencyLabel(dep, tasks)}`}
                                className="rounded border border-line bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-fg-muted"
                              >
                                {dependencyLabel(dep, tasks)}
                              </span>
                            ))}
                          </span>
                        ) : null}
                        <motion.span
                          key={task.status}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(task.status)}`}
                          initial={
                            prefersReducedMotion ? false : { scale: 0.94 }
                          }
                          animate={{ scale: 1 }}
                          transition={{ duration: 0.2, ease }}
                        >
                          {STATUS_LABEL[task.status]}
                        </motion.span>
                      </span>
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                    {isExpanded && task.subtasks.length > 0 ? (
                      <motion.div
                        className="relative overflow-hidden"
                        initial={
                          prefersReducedMotion
                            ? { opacity: 1 }
                            : { opacity: 0, height: 0 }
                        }
                        animate={{ opacity: 1, height: "auto" }}
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, height: 0 }
                        }
                        transition={{ duration: 0.22, ease }}
                      >
                        <div
                          aria-hidden
                          className="absolute bottom-1 left-[18px] top-0 border-l border-dashed border-line"
                        />
                        <ul className="mb-1.5 ml-2 mr-1 mt-0.5 space-y-0.5">
                          {task.subtasks.map((subtask, subIndex) => {
                            const key = `${task.id}-${subtask.id}`;
                            const open = Boolean(expandedSubtasks[key]);
                            return (
                              <motion.li
                                key={subtask.id}
                                className="pl-6"
                                initial={
                                  prefersReducedMotion
                                    ? false
                                    : { opacity: 0, x: -6 }
                                }
                                animate={{ opacity: 1, x: 0 }}
                                transition={{
                                  duration: 0.2,
                                  delay: prefersReducedMotion
                                    ? 0
                                    : subIndex * 0.04,
                                  ease,
                                }}
                              >
                                <div className="flex items-start rounded-md p-1 transition-colors hover:bg-surface">
                                  <button
                                    type="button"
                                    className="mr-2 mt-0.5 flex shrink-0"
                                    aria-label={STATUS_LABEL[subtask.status]}
                                    onClick={() =>
                                      openIfPossible(subtask.orderId)
                                    }
                                  >
                                    <StatusIcon
                                      status={subtask.status}
                                      size={14}
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    className="min-w-0 flex-1 text-left"
                                    onClick={() =>
                                      toggleSubtask(task.id, subtask.id)
                                    }
                                    aria-expanded={open}
                                  >
                                    <span
                                      className={`block text-[13px] leading-snug ${
                                        subtask.status === "completed"
                                          ? "text-fg-muted line-through"
                                          : "text-fg"
                                      }`}
                                    >
                                      {subtask.title}
                                    </span>
                                  </button>
                                </div>

                                <AnimatePresence initial={false}>
                                  {open ? (
                                    <motion.div
                                      className="ml-1.5 overflow-hidden border-l border-dashed border-line pl-5"
                                      initial={
                                        prefersReducedMotion
                                          ? { opacity: 1 }
                                          : { opacity: 0, height: 0 }
                                      }
                                      animate={{ opacity: 1, height: "auto" }}
                                      exit={
                                        prefersReducedMotion
                                          ? { opacity: 0 }
                                          : { opacity: 0, height: 0 }
                                      }
                                      transition={{ duration: 0.2, ease }}
                                    >
                                      <p className="py-1.5 text-xs leading-relaxed text-fg-muted">
                                        {subtask.description}
                                      </p>
                                      {subtask.limitsSummary ? (
                                        <p className="pb-1 text-[11px] leading-relaxed text-fg-muted">
                                          {subtask.limitsSummary}
                                        </p>
                                      ) : null}
                                      {subtask.tools.length > 0 ? (
                                        <div className="mb-1.5 flex flex-wrap gap-1">
                                          {subtask.tools.map((tool) => (
                                            <span
                                              key={tool}
                                              className="rounded border border-line bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-fg-muted"
                                            >
                                              {tool}
                                            </span>
                                          ))}
                                        </div>
                                      ) : null}
                                      {subtask.orderId ? (
                                        <button
                                          type="button"
                                          className="mb-1.5 text-[11px] font-medium text-accent hover:underline"
                                          onClick={() =>
                                            onOpenOrder(subtask.orderId!)
                                          }
                                        >
                                          Abrir solicitação
                                        </button>
                                      ) : null}
                                    </motion.div>
                                  ) : null}
                                </AnimatePresence>
                              </motion.li>
                            );
                          })}
                        </ul>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {/* Passo raiz sem subtasks: detalhe no expand */}
                  <AnimatePresence initial={false}>
                    {isExpanded &&
                    task.subtasks.length === 0 &&
                    task.kind === "step" ? (
                      <motion.div
                        className="mx-2 mb-2 overflow-hidden rounded-md border border-line bg-subtle/40 px-3 py-2"
                        initial={
                          prefersReducedMotion
                            ? { opacity: 1 }
                            : { opacity: 0, height: 0 }
                        }
                        animate={{ opacity: 1, height: "auto" }}
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, height: 0 }
                        }
                        transition={{ duration: 0.2, ease }}
                      >
                        <p className="text-xs leading-relaxed text-fg-muted">
                          {task.description}
                        </p>
                        {task.orderId ? (
                          <button
                            type="button"
                            className="mt-1.5 text-[11px] font-medium text-accent hover:underline"
                            onClick={() => onOpenOrder(task.orderId!)}
                          >
                            Abrir solicitação
                          </button>
                        ) : null}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
        </LayoutGroup>
      </motion.div>
    </section>
  );
}

