import { describe, expect, it } from 'vitest';
import {
  summarizeBurnContributors,
  summarizeSurvivalContributors,
} from '@/lib/analytics/spend-breakdown';

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

describe('summarizeSurvivalContributors', () => {
  it('ranks survival merchants and ignores creep', () => {
    const { total, contributors } = summarizeSurvivalContributors([
      {
        amount: 200,
        date: daysAgo(2),
        name: 'SRP',
        category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
      },
      {
        amount: 100,
        date: daysAgo(3),
        name: 'SRP',
        category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
      },
      {
        amount: 500,
        date: daysAgo(1),
        name: 'CREED',
        category: 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE',
      },
    ]);
    expect(total).toBe(300);
    expect(contributors[0]?.display_name.toLowerCase()).toContain('srp');
    expect(contributors.some((c) => c.display_name.toLowerCase().includes('creed'))).toBe(false);
  });

  it('drops insurers from contributors when insurance pad is active', () => {
    const { contributors } = summarizeSurvivalContributors(
      [
        {
          amount: 1808,
          date: daysAgo(2),
          name: 'ROOT',
          category: 'GENERAL_SERVICES_INSURANCE',
        },
        {
          amount: 90,
          date: daysAgo(1),
          name: 'SRP',
          category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
        },
      ],
      {
        sinkingFunds: [
          {
            fund_name: 'Vehicle insurances',
            target_amount: 1600,
            recurring_schedule: 'Semi-Annual',
          },
        ],
      }
    );
    expect(contributors.some((c) => c.display_name.toLowerCase().includes('root'))).toBe(false);
    expect(contributors.some((c) => c.display_name.toLowerCase().includes('srp'))).toBe(true);
  });
});

describe('summarizeBurnContributors', () => {
  it('splits survival vs creep totals', () => {
    const result = summarizeBurnContributors([
      {
        amount: 200,
        date: daysAgo(2),
        name: 'SRP',
        category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
      },
      {
        amount: 50,
        date: daysAgo(1),
        name: 'Spotify',
        category: 'ENTERTAINMENT_MUSIC_AND_AUDIO',
      },
    ]);
    expect(result.survival_total).toBe(200);
    expect(result.creep_total).toBe(50);
    expect(result.total).toBe(250);
  });
});
