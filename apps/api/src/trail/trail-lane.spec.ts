import { describe, expect, it } from 'vitest';
import type { Order } from '../orders/order.types.js';
import { deriveTrailLane } from './trail-lane.js';

function order(partial: Partial<Order>): Order {
  return partial as Order;
}

describe('deriveTrailLane', () => {
  it('sem pedido → planned', () => {
    expect(deriveTrailLane(null)).toBe('planned');
  });

  it('needs_confirmation → needs_you', () => {
    expect(
      deriveTrailLane(order({ status: 'needs_confirmation' })),
    ).toBe('needs_you');
  });

  it('running → working', () => {
    expect(deriveTrailLane(order({ status: 'running' }))).toBe('working');
  });

  it('done → done', () => {
    expect(
      deriveTrailLane(order({ status: 'done', executionState: 'finished' })),
    ).toBe('done');
  });

  it('error → needs_you', () => {
    expect(deriveTrailLane(order({ status: 'error' }))).toBe('needs_you');
  });
});
