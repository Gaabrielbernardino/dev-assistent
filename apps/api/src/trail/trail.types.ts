import type { AgentBackendId } from '../agent/backend.js';

/** Lane derivada — nunca é fonte da verdade persistida. */
export type TrailLane =
  | 'planned'
  | 'working'
  | 'needs_you'
  | 'in_review'
  | 'ready_to_merge'
  | 'done';

export const TRAIL_LANES: TrailLane[] = [
  'planned',
  'working',
  'needs_you',
  'in_review',
  'ready_to_merge',
  'done',
];

export const TRAIL_MAX_WORKERS = 6;

export type TrailWorkerCard = {
  id: string;
  trailRunId: string | null;
  workSessionId: string;
  projectSlug: string;
  title: string;
  sortOrder: number;
  branch: string | null;
  worktreePath: string | null;
  baseBranch: string | null;
  agentProvider: AgentBackendId;
  prUrl: string | null;
  ciStatus: 'unknown' | 'pending' | 'passing' | 'failing' | null;
  reviewStatus: 'none' | 'pending' | 'changes_requested' | 'approved' | null;
  lane: TrailLane;
  lastOrderId: string | null;
  lastOrderStatus: string | null;
  progressPhase: string | null;
  highImpact: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TrailBoard = {
  projectSlug: string;
  /** Fatia A: ainda sem TrailRun persistido. */
  run: null;
  columns: Record<TrailLane, TrailWorkerCard[]>;
  totals: Record<TrailLane, number>;
};
