import { describe, expect, it } from 'vitest';
import { computeSavingsRatio, detectSubscriptionLeaks } from '@/lib/analytics/savings-leak';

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

describe('detectSubscriptionLeaks', () => {
  it('flags repeating subscription-like merchants', () => {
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
});
