import { describe, expect, it } from 'vitest';
import {
  inferAgyPlan,
  parseAgyUsagePayload,
  parseClaudeRateLimitFromStream,
  parseCodexDoctorAuth,
} from './account-usage.js';
import { parseCursorUsageSummary } from './cursor-account-usage.js';

describe('account-usage', () => {
  it('parseia buckets do agy usage', () => {
    const parsed = parseAgyUsagePayload(
      {
        command: {
          data: {
            description: 'Quota tip.',
            groups: [
              {
                name: 'Gemini Models',
                buckets: [
                  {
                    id: 'gemini-weekly',
                    name: 'Weekly Limit Remaining',
                    window: 'weekly',
                    remaining_fraction: 0.98,
                    reset_time: '2026-12-14T02:30:19Z',
                  },
                  {
                    id: 'gemini-5h',
                    name: 'Five Hour Limit Remaining',
                    window: '5h',
                    remaining_fraction: 0.3,
                    reset_time: '2026-12-07T07:30:19Z',
                  },
                ],
              },
            ],
          },
        },
      },
      {
        provider: 'antigravity',
        label: 'Antigravity',
        ready: true,
        planLabel: 'Antigravity',
        planKind: 'pro',
        updatedAt: '2026-12-07T00:00:00Z',
      },
    );

    expect(parsed.source).toBe('live');
    expect(parsed.buckets).toHaveLength(2);
    expect(parsed.buckets[0]?.usedPercent).toBe(2);
    expect(parsed.buckets[1]?.usedPercent).toBe(70);
  });

  it('parseia rate_limit_event do Claude stream-json', () => {
    const stream = [
      '{"type":"system","subtype":"init"}',
      JSON.stringify({
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'allowed',
          rateLimitType: 'five_hour',
          unifiedWindows: {
            five_hour: { utilization: 0.12, resetsAt: 1790578200 },
            seven_day: { utilization: 0.26, resetsAt: 1791036000 },
          },
        },
      }),
      '{"type":"result","result":"ok"}',
    ].join('\n');

    const { buckets, status } = parseClaudeRateLimitFromStream(stream);
    expect(status).toBe('allowed');
    expect(buckets).toHaveLength(2);
    expect(buckets[0]?.usedPercent).toBe(12);
    expect(buckets[1]?.usedPercent).toBe(26);
    expect(buckets[0]?.resetAt).toBeTruthy();
  });

  it('parseia auth mode do codex doctor', () => {
    expect(
      parseCodexDoctorAuth({
        checks: {
          'auth.credentials': {
            summary: 'auth is configured',
            details: { 'stored auth mode': 'chatgpt' },
          },
        },
      }).mode,
    ).toBe('chatgpt');

    expect(
      parseCodexDoctorAuth({
        checks: {
          'auth.credentials': {
            details: { 'stored auth mode': 'apikey' },
          },
        },
      }).mode,
    ).toBe('api');
  });

  it('infere tier do Antigravity por campo explícito e por frase afirmativa', () => {
    expect(
      inferAgyPlan({
        command: { data: { subscription_type: 'pro' } },
      }),
    ).toEqual({ planLabel: 'Google AI Pro', planKind: 'pro' });

    expect(
      inferAgyPlan({
        command: {
          data: {
            description: 'You are on the free tier until upgrade.',
          },
        },
      }),
    ).toEqual({ planLabel: 'Gratuito', planKind: 'free' });

    expect(
      inferAgyPlan({
        command: {
          data: {
            description: 'If on a supported paid plan, quotas differ.',
          },
        },
      }),
    ).toBeNull();
  });

  it('parseia usage-summary do Cursor em barras Pro', () => {
    const parsed = parseCursorUsageSummary({
      membershipType: 'pro',
      billingCycleEnd: '2026-12-11T12:00:00.000Z',
      individualUsage: {
        plan: {
          autoPercentUsed: 75.2,
          apiPercentUsed: 100,
          totalPercentUsed: 75.4,
          used: 754,
          limit: 1000,
        },
      },
    });
    expect(parsed.planLabel).toBe('Pro');
    expect(parsed.buckets.map((b) => b.label)).toEqual([
      'Cursor Models',
      'Other Models',
      'Plano',
    ]);
    expect(parsed.buckets[0]?.usedPercent).toBe(75);
    expect(parsed.buckets[1]?.usedPercent).toBe(100);
    expect(parsed.buckets[2]?.usedPercent).toBe(75);
  });
});
