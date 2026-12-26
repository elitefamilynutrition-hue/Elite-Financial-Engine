import { describe, expect, it } from 'vitest';
import {
  accrueManualLoan,
  buildLoanPaymentPrompt,
  dueDateForMonth,
  findLoanPaymentMatch,
  liveManualDebtTotal,
} from '@/lib/analytics/manual-loan';

const corvette = {
  id: 'vette-1',
  account_name: '2017 Chevrolet Corvette 3LT',
  institution_name: 'Bridgecrest',
  current_balance: 45_877.46,
  interest_rate: 6.99,
  minimum_payment: 733,
  due_date_day: 30,
  status: 'active',
  balance_as_of: '2026-12-23',
  last_verified_cycle: '2026-11',
};

describe('accrueManualLoan', () => {
  it('adds simple daily APR/365 interest from the last confirmed balance date', () => {
    const live = accrueManualLoan(corvette, '2026-12-26');
    expect(live.days_accrued).toBe(3);
    expect(live.daily_interest).toBeCloseTo(8.79, 2);
    expect(live.accrued_interest).toBeCloseTo(26.36, 1);
    expect(live.live_balance).toBeCloseTo(45_903.82, 1);
  });

  it('does not accrue on the same day the balance was confirmed', () => {
    const live = accrueManualLoan({ ...corvette, balance_as_of: '2026-12-26' }, '2026-12-26');
    expect(live.days_accrued).toBe(0);
    expect(live.live_balance).toBe(45_877.46);
  });
});

describe('liveManualDebtTotal', () => {
  it('sums accrued live balances and skips paid-off rows', () => {
    const total = liveManualDebtTotal(
      [corvette, { ...corvette, id: 'old', status: 'paid_off', current_balance: 0 }],
      '2026-12-26'
    );
    expect(total).toBeCloseTo(45_903.82, 1);
  });
});

describe('findLoanPaymentMatch', () => {
  it('matches a Bridgecrest $733 debit near the due window', () => {
    const match = findLoanPaymentMatch(
      corvette,
      [
        {
          id: 'tx-1',
          date: '2026-11-30',
          amount: 733,
          name: 'Bridgecrest DT RETAIL PPD ID: 2860677984',
          merchant_name: 'Bridgecrest',
        },
        {
          id: 'tx-2',
          date: '2026-11-30',
          amount: 2000,
          name: 'To Loan 0400',
        },
      ],
      '2026-11-30',
      '2026-12-02'
    );

    expect(match?.transaction_id).toBe('tx-1');
    expect(match?.amount).toBe(733);
  });
});

describe('buildLoanPaymentPrompt', () => {
  it('asks the user to verify once the due day arrives and a debit is visible', () => {
    const prompt = buildLoanPaymentPrompt(
      corvette,
      [
        {
          id: 'tx-dec',
          date: '2026-12-30',
          amount: 733,
          name: 'Bridgecrest DT RETAIL PPD',
          merchant_name: 'Bridgecrest',
        },
      ],
      '2026-12-30'
    );

    expect(dueDateForMonth(2026, 11, 30)).toBe('2026-12-30');
    expect(prompt?.status).toBe('due');
    expect(prompt?.match?.amount).toBe(733);
  });

  it('asks for a due day when none is stored', () => {
    const prompt = buildLoanPaymentPrompt({ ...corvette, due_date_day: null }, [], '2026-12-26');
    expect(prompt?.status).toBe('needs_due_day');
  });
});
