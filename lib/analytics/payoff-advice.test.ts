import { describe, expect, it } from 'vitest';
import {
  computePayoffAdvice,
  futureValueMonthly,
  simulateLoanPayoff,
} from '@/lib/analytics/payoff-advice';

describe('simulateLoanPayoff', () => {
  it('computes exact amortization payoff months and interest', () => {
    // $10,000 @ 6% APR with $500/mo -> ~22 months
    const sim = simulateLoanPayoff(10_000, 6, 500);
    expect(sim.solvable).toBe(true);
    expect(sim.months).toBeGreaterThanOrEqual(21);
    expect(sim.months).toBeLessThanOrEqual(22);
    expect(sim.total_interest).toBeGreaterThan(500);
    expect(sim.total_interest).toBeLessThan(700);
  });

  it('marks unsolvable when payment does not cover monthly interest', () => {
    const sim = simulateLoanPayoff(50_000, 12, 400); // $500/mo interest > $400 payment
    expect(sim.solvable).toBe(false);
  });
});

describe('computePayoffAdvice', () => {
  it('recommends stacking freed $350/mo motorcycle payment onto highest-APR debt', () => {
    const advice = computePayoffAdvice({
      paidOffAccounts: [
        {
          id: 'moto-1',
          account_name: 'Motorcycle Loan',
          freed_monthly_cashflow: 350,
          paid_off_at: '2026-12-22T00:00:00Z',
        },
      ],
      activeDebts: [
        {
          id: 'car-1',
          account_name: 'Auto Loan',
          current_balance: 18_000,
          interest_rate: 7.5,
          minimum_payment: 380,
        },
        {
          id: 'student-1',
          account_name: 'Student Loan',
          current_balance: 12_000,
          interest_rate: 4.5,
          minimum_payment: 200,
        },
      ],
      liquidCapital: 30_000,
      survivalFloor: 24_000,
      wealthQuotaRemainingMonthly: 400,
      yearsToRetirement: 20,
      expectedReturnPct: 8,
    });

    expect(advice.total_freed_monthly).toBe(350);
    expect(advice.total_freed_annual).toBe(4_200);
    expect(advice.primary?.kind).toBe('debt_avalanche');
    expect(advice.primary?.target_account_name).toBe('Auto Loan');
    expect(advice.primary?.months_saved).toBeGreaterThan(20);
    expect(advice.primary?.years_saved).toBeGreaterThan(1.5);
    expect(advice.primary?.interest_saved).toBeGreaterThan(1_500);
  });

  it('prioritizes emergency floor when underfunded and no high-APR credit debt', () => {
    const advice = computePayoffAdvice({
      paidOffAccounts: [
        { id: 'moto-1', account_name: 'Motorcycle', freed_monthly_cashflow: 350 },
      ],
      activeDebts: [
        {
          id: 'low-apr',
          account_name: 'Low APR Loan',
          current_balance: 10_000,
          interest_rate: 4.0,
          minimum_payment: 250,
        },
      ],
      liquidCapital: 10_000,
      survivalFloor: 17_000,
      yearsToRetirement: 20,
    });

    expect(advice.primary?.kind).toBe('emergency_floor');
    expect(advice.primary?.months_saved).toBe(20); // $7,000 / $350
  });

  it('recommends investing when debt-free and emergency floor is funded', () => {
    const advice = computePayoffAdvice({
      paidOffAccounts: [
        { id: 'moto-1', account_name: 'Motorcycle', freed_monthly_cashflow: 350 },
      ],
      activeDebts: [],
      liquidCapital: 40_000,
      survivalFloor: 25_000,
      wealthQuotaRemainingMonthly: 0,
      yearsToRetirement: 20,
      expectedReturnPct: 8,
    });

    expect(advice.primary?.kind).toBe('invest_compound');
    expect(advice.primary?.projected_future_value).toBeCloseTo(
      futureValueMonthly(350, 8, 20),
      1
    );
    expect(advice.primary?.projected_future_value).toBeGreaterThan(200_000);
  });
});
