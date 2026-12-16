import { describe, expect, it } from 'vitest';
import {
  computeSavingsRatio,
  detectSubscriptionLeaks,
  isNonSubscriptionSpend,
} from '@/lib/analytics/savings-leak';

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

describe('computeSavingsRatio', () => {
  it('computes inflow vs lifestyle outflow (Plaid: negative = money in)', () => {
    const result = computeSavingsRatio(
      [
        {
          amount: -3000,
          date: daysAgo(2),
          name: 'ACME Payroll',
          category: 'INCOME_WAGES',
          transaction_intent: 'offense',
        },
        {
          amount: 400,
          date: daysAgo(1),
          name: 'Rent',
          category: 'RENT_AND_UTILITIES_RENT',
          transaction_intent: 'survival',
        },
        {
          amount: 50,
          date: daysAgo(1),
          name: 'Spotify',
          category: 'Entertainment',
          transaction_intent: 'creep',
        },
      ],
      30
    );
    expect(result.net_inflow).toBeGreaterThan(0);
    expect(result.operational_outflow).toBeGreaterThan(0);
    expect(result.monthly_savings).toBe(result.net_inflow - result.operational_outflow);
  });
});

describe('isNonSubscriptionSpend', () => {
  it('flags restaurants and merchandise PFC', () => {
    expect(
      isNonSubscriptionSpend({
        amount: 40,
        date: daysAgo(1),
        name: 'Texas Roadhouse',
        category: 'FOOD_AND_DRINK_RESTAURANT',
      })
    ).toBe(true);
    expect(
      isNonSubscriptionSpend({
        amount: 40,
        date: daysAgo(1),
        name: 'TARGET',
        category: 'GENERAL_MERCHANDISE_SUPERSTORES',
      })
    ).toBe(true);
  });

  it('does not flag streaming PFC', () => {
    expect(
      isNonSubscriptionSpend({
        amount: 16,
        date: daysAgo(1),
        name: 'Netflix',
        category: 'ENTERTAINMENT_TV_AND_MOVIES',
      })
    ).toBe(false);
  });
});

describe('detectSubscriptionLeaks', () => {
  it('flags repeating known subscription merchants', () => {
    const leaks = detectSubscriptionLeaks(
      [
        {
          amount: 15.99,
          date: daysAgo(10),
          name: 'Spotify',
          merchant_name: 'Spotify',
          category: 'ENTERTAINMENT_MUSIC_AND_AUDIO',
          transaction_intent: 'creep',
        },
        {
          amount: 15.99,
          date: daysAgo(40),
          name: 'Spotify',
          merchant_name: 'Spotify',
          category: 'ENTERTAINMENT_MUSIC_AND_AUDIO',
          transaction_intent: 'creep',
        },
        {
          amount: 15.99,
          date: daysAgo(70),
          name: 'Spotify',
          merchant_name: 'Spotify',
          category: 'ENTERTAINMENT_MUSIC_AND_AUDIO',
          transaction_intent: 'creep',
        },
      ],
      120
    );
    expect(leaks.some((l) => l.display_name.toLowerCase().includes('spotify'))).toBe(true);
  });

  it('does not flag restaurants that repeat a couple times', () => {
    const leaks = detectSubscriptionLeaks(
      [
        {
          amount: 43,
          date: daysAgo(10),
          name: 'Texas Roadhouse',
          category: 'FOOD_AND_DRINK_RESTAURANT',
          transaction_intent: 'creep',
        },
        {
          amount: 45,
          date: daysAgo(40),
          name: 'Texas Roadhouse',
          category: 'FOOD_AND_DRINK_RESTAURANT',
          transaction_intent: 'creep',
        },
        {
          amount: 26,
          date: daysAgo(5),
          name: "McDonald's",
          category: 'FOOD_AND_DRINK_RESTAURANT',
          transaction_intent: 'creep',
        },
        {
          amount: 26,
          date: daysAgo(35),
          name: "McDonald's",
          category: 'FOOD_AND_DRINK_RESTAURANT',
          transaction_intent: 'creep',
        },
        {
          amount: 23,
          date: daysAgo(8),
          name: 'TARGET',
          category: 'GENERAL_MERCHANDISE_SUPERSTORES',
          transaction_intent: 'creep',
        },
        {
          amount: 23,
          date: daysAgo(38),
          name: 'TARGET',
          category: 'GENERAL_MERCHANDISE_SUPERSTORES',
          transaction_intent: 'creep',
        },
        {
          amount: 23,
          date: daysAgo(68),
          name: 'TARGET',
          category: 'GENERAL_MERCHANDISE_SUPERSTORES',
          transaction_intent: 'creep',
        },
      ],
      120
    );
    expect(leaks.some((l) => /roadhouse|mcdonald|target/i.test(l.display_name))).toBe(false);
  });

  it('respects one-off exclusions', () => {
    const leaks = detectSubscriptionLeaks(
      [
        {
          amount: 12.99,
          date: daysAgo(10),
          name: 'Hulu',
          merchant_name: 'Hulu',
          category: 'ENTERTAINMENT_TV_AND_MOVIES',
          transaction_intent: 'creep',
          override_reason: 'one_off',
          exclude_from_burn: true,
        },
        {
          amount: 12.99,
          date: daysAgo(40),
          name: 'Hulu',
          merchant_name: 'Hulu',
          category: 'ENTERTAINMENT_TV_AND_MOVIES',
          transaction_intent: 'creep',
          override_reason: 'one_off',
          exclude_from_burn: true,
        },
      ],
      120
    );
    expect(leaks.some((l) => l.display_name.toLowerCase().includes('hulu'))).toBe(false);
  });

  it('excludes survival utilities and loans from leak scan', () => {
    const leaks = detectSubscriptionLeaks(
      [
        {
          amount: 180,
          date: daysAgo(5),
          name: 'SRP',
          merchant_name: 'SRP',
          category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
          transaction_intent: 'survival',
        },
        {
          amount: 180,
          date: daysAgo(35),
          name: 'SRP',
          merchant_name: 'SRP',
          category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
          transaction_intent: 'survival',
        },
        {
          amount: 420,
          date: daysAgo(8),
          name: 'BRIDGECREST',
          merchant_name: 'Bridgecrest',
          category: 'LOAN_PAYMENTS_CAR_PAYMENT',
          transaction_intent: 'survival',
        },
        {
          amount: 420,
          date: daysAgo(38),
          name: 'BRIDGECREST',
          merchant_name: 'Bridgecrest',
          category: 'LOAN_PAYMENTS_CAR_PAYMENT',
          transaction_intent: 'survival',
        },
      ],
      120
    );
    expect(leaks.some((l) => l.display_name.toLowerCase().includes('srp'))).toBe(false);
    expect(leaks.some((l) => l.display_name.toLowerCase().includes('bridgecrest'))).toBe(false);
  });

  it('does not treat two irregular entertainment hits as a monthly sub', () => {
    const leaks = detectSubscriptionLeaks(
      [
        {
          amount: 43,
          date: daysAgo(20),
          name: 'Desert Amphitheater',
          category: 'ENTERTAINMENT_OTHER_ENTERTAINMENT',
          transaction_intent: 'creep',
        },
        {
          amount: 43,
          date: daysAgo(55),
          name: 'Desert Amphitheater',
          category: 'ENTERTAINMENT_OTHER_ENTERTAINMENT',
          transaction_intent: 'creep',
        },
      ],
      120
    );
    expect(leaks.some((l) => /amphitheater/i.test(l.display_name))).toBe(false);
  });
});
