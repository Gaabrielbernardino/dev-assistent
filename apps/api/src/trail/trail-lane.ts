import type { Order } from '../orders/order.types.js';
import type { TrailLane } from './trail.types.js';

/**
 * Deriva a lane a partir do último pedido da sessão.
 * Fatia A: sem PR/CI — `in_review` / `ready_to_merge` nunca saem daqui.
 */
export function deriveTrailLane(order: Order | null | undefined): TrailLane {
  if (!order) return 'planned';

  if (
    order.status === 'needs_confirmation' ||
    order.executionState === 'waiting_confirmation' ||
    order.status === 'error' ||
    order.status === 'failed'
  ) {
    return 'needs_you';
  }

  if (
    order.status === 'running' ||
    order.executionState === 'running' ||
    order.executionState === 'processing' ||
    order.executionState === 'retrying'
  ) {
    return 'working';
  }

  if (
    order.status === 'done' ||
    order.status === 'accepted_stub' ||
    order.status === 'cancelled' ||
    order.status === 'undone' ||
    order.status === 'rejected' ||
    order.executionState === 'finished'
  ) {
    return 'done';
  }

  return 'planned';
}
