export type RunTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
};

export type RunTaskUsage = {
  label: string;
  status: string | null;
  modelId: string | null;
  usage: RunTokenUsage | null;
  costUsd: number | null;
};

export type RunUsageSnapshot = {
  modelId: string | null;
  usage: RunTokenUsage | null;
  costUsd: number | null;
  tasks: RunTaskUsage[];
};

type TokenLike = {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
};

type StreamLike = {
  type?: string;
  status?: string;
  text?: string;
  model?: { id?: string };
  usage?: TokenLike;
};

type ModelLike = { id?: string } | null | undefined;

type RunResultLike = {
  model?: ModelLike;
  usage?: TokenLike;
};

type AgentUsageLike = {
  usage?: TokenLike;
  cost?: { chargedCents?: number; rawCostCents?: number };
  runs?: Array<{
    runId: string;
    usage: TokenLike;
    cost?: { chargedCents?: number; rawCostCents?: number };
  }>;
};

function mapTokens(raw: TokenLike | null | undefined): RunTokenUsage | null {
  if (!raw) return null;
  const inputTokens = raw.inputTokens ?? 0;
  const outputTokens = raw.outputTokens ?? 0;
  const cacheReadTokens = raw.cacheReadTokens ?? 0;
  const cacheWriteTokens = raw.cacheWriteTokens ?? 0;
  const totalTokens =
    raw.totalTokens ?? inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  if (totalTokens <= 0 && inputTokens <= 0 && outputTokens <= 0) return null;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    reasoningTokens: raw.reasoningTokens,
  };
}

function centsToUsd(cents: number | undefined): number | null {
  if (cents === undefined || !Number.isFinite(cents)) return null;
  return cents / 100;
}

function addUsage(
  base: RunTokenUsage | null,
  next: RunTokenUsage | null,
): RunTokenUsage | null {
  if (!next) return base;
  if (!base) return { ...next };
  return {
    inputTokens: base.inputTokens + next.inputTokens,
    outputTokens: base.outputTokens + next.outputTokens,
    cacheReadTokens: base.cacheReadTokens + next.cacheReadTokens,
    cacheWriteTokens: base.cacheWriteTokens + next.cacheWriteTokens,
    totalTokens: base.totalTokens + next.totalTokens,
    reasoningTokens: (base.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0),
  };
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value > 0 && value < 0.01) {
    return '< $0.01';
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export class RunUsageTracker {
  private modelId: string | null = null;
  private usage: RunTokenUsage | null = null;
  private costUsd: number | null = null;
  private tasks: RunTaskUsage[] = [];
  private openTaskIndex = -1;

  constructor(initialModelId?: string | null) {
    if (initialModelId?.trim()) this.modelId = initialModelId.trim();
  }

  ingest(event: StreamLike): void {
    if (event.type === 'system' && event.model?.id) {
      this.modelId = event.model.id;
      return;
    }

    if (event.type === 'task') {
      const label = event.text?.trim() || 'Task';
      this.tasks.push({
        label,
        status: event.status?.trim() || null,
        modelId: this.modelId,
        usage: null,
        costUsd: null,
      });
      this.openTaskIndex = this.tasks.length - 1;
      return;
    }

    if (event.type === 'usage' && event.usage) {
      const mapped = mapTokens(event.usage);
      if (!mapped) return;
      this.usage = addUsage(this.usage, mapped);
      if (this.openTaskIndex >= 0 && this.tasks[this.openTaskIndex]) {
        this.tasks[this.openTaskIndex] = {
          ...this.tasks[this.openTaskIndex],
          usage: addUsage(this.tasks[this.openTaskIndex].usage, mapped),
        };
        this.openTaskIndex = -1;
      }
    }
  }

  snapshot(): RunUsageSnapshot {
    return {
      modelId: this.modelId,
      usage: this.usage,
      costUsd: this.costUsd,
      tasks: this.tasks.map((task) => ({ ...task })),
    };
  }

  finalize(
    result: RunResultLike,
    agentUsage?: AgentUsageLike | null,
  ): RunUsageSnapshot {
    if (result.model?.id) {
      this.modelId = result.model.id;
    }
    const resultUsage = mapTokens(result.usage);
    if (resultUsage) {
      this.usage = addUsage(this.usage, resultUsage);
    }

    if (agentUsage?.cost) {
      this.costUsd = centsToUsd(agentUsage.cost.chargedCents);
    }

    const runs = agentUsage?.runs ?? [];
    if (runs.length > 0 && runs.length === this.tasks.length) {
      this.tasks = this.tasks.map((task, index) => {
        const run = runs[index];
        const usage = mapTokens(run?.usage) ?? task.usage;
        const costUsd =
          centsToUsd(run?.cost?.chargedCents) ??
          task.costUsd;
        return {
          ...task,
          usage,
          costUsd,
          modelId: task.modelId ?? this.modelId,
        };
      });
    } else if (runs.length === 1 && this.tasks.length === 0) {
      const run = runs[0];
      const usage = mapTokens(run.usage);
      if (usage) this.usage = addUsage(this.usage, usage);
      this.costUsd =
        centsToUsd(run.cost?.chargedCents) ??
        this.costUsd;
    } else if (runs.length === 1 && this.tasks.length > 0) {
      const run = runs[0];
      this.costUsd =
        centsToUsd(run.cost?.chargedCents) ??
        this.costUsd;
    }

    if (this.tasks.length === 0 && (this.usage || this.modelId)) {
      this.tasks.push({
        label: 'Execução principal',
        status: 'finished',
        modelId: this.modelId,
        usage: this.usage,
        costUsd: this.costUsd,
      });
    }

    return this.snapshot();
  }
}