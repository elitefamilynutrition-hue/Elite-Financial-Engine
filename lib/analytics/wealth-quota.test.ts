import { describe, expect, it } from 'vitest';
import {
  computeWealthQuota,
  inferPeriodsPerYear,
  institutionYtdFromProfile,
  monthsRemainingInYear,
} from '@/lib/analytics/wealth-quota';

const semiMonthlyStub = {
  // 15 calendar days → semi-monthly (24); avoid 14-day bi-weekly bucket
  pay_period_start: '2026-03-01',
  pay_period_end: '2026-03-16',
  gross_pay: 5000,
  net_pay: 3200,
  pre_tax_401k: 400,
  post_tax_roth_401k: 100,
  hsa_contribution: 50,
  employer_401k_match: 200,
};

describe('inferPeriodsPerYear', () => {
  it('detects semi-monthly', () => {
    expect(inferPeriodsPerYear(semiMonthlyStub)).toBe(24);
  });

  it('detects bi-weekly', () => {
    expect(
      inferPeriodsPerYear({
        ...semiMonthlyStub,
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-14',
      })
    ).toBe(26);
  });
});

describe('computeWealthQuota', () => {
  it('includes employer match in run-rate credited', () => {
    const q = computeWealthQuota(semiMonthlyStub);
    // (400+100+50+200) * 24 = 18000
    expect(q.credited_source).toBe('run_rate');
    expect(q.credited_annual).toBe(18000);
    expect(q.employee_credited_annual).toBe(12000);
    expect(q.employer_credited_annual).toBe(4800);
    expect(q.hsa_credited_annual).toBe(1200);
    expect(q.target_annual).toBe(24000); // 5000*24*0.2
    expect(q.remaining_annual).toBe(6000);
  });

  it('prefers institution YTD over run-rate (Fidelity parity)', () => {
    const q = computeWealthQuota(semiMonthlyStub, {
      institutionYtd: {
        employee: 15000,
        employer: 6458.08,
        hsa: 0,
        source: 'Fidelity',
        asOf: '2026-06-15',
      },
      asOf: new Date(2026, 5, 15), // local June 15
    });
    expect(q.credited_source).toBe('institution_ytd');
    expect(q.credited_annual).toBe(21458.08);
    expect(q.institution_source).toBe('Fidelity');
    expect(q.remaining_annual).toBe(round2(24000 - 21458.08));
    // catch-up pace: remaining / months left (Jun → 7 months: 6..12)
    expect(q.months_remaining_in_year).toBe(7);
    expect(q.remaining_monthly).toBe(round2((24000 - 21458.08) / 7));
  });

  it('uses paystub YTD when institution override is absent', () => {
    const q = computeWealthQuota({
      ...semiMonthlyStub,
      ytd_employee_deferrals: 10000,
      ytd_employer_match: 3000,
      ytd_hsa: 500,
      pay_date: '2026-04-30',
    });
    expect(q.credited_source).toBe('paystub_ytd');
    expect(q.credited_annual).toBe(13500);
  });

  it('falls back to salary when stub is missing', () => {
    const q = computeWealthQuota(null, 100000);
    expect(q.credited_source).toBe('none');
    expect(q.target_annual).toBe(20000);
    expect(q.credited_annual).toBe(0);
  });
});

describe('institutionYtdFromProfile', () => {
  it('returns null when empty', () => {
    expect(institutionYtdFromProfile({ retirement_ytd_employee: 0 })).toBeNull();
  });

  it('maps profile fields', () => {
    expect(
      institutionYtdFromProfile({
        retirement_ytd_employee: 100,
        retirement_ytd_employer: 50,
        retirement_ytd_source: 'Vanguard',
        retirement_ytd_as_of: '2026-05-01',
      })
    ).toEqual({
      employee: 100,
      employer: 50,
      hsa: 0,
      asOf: '2026-05-01',
      source: 'Vanguard',
    });
  });
});

describe('monthsRemainingInYear', () => {
  it('counts inclusive remaining months', () => {
    expect(monthsRemainingInYear(new Date(2026, 0, 15))).toBe(12);
    expect(monthsRemainingInYear(new Date(2026, 11, 1))).toBe(1);
  });

  it('grounds gross_annual and 20% target in ytd_gross_pay at year-end', () => {
    const q = computeWealthQuota(
      {
        pay_period_start: '2026-12-01',
        pay_period_end: '2026-12-16',
        pay_date: '2026-12-22',
        gross_pay: 7_500,
        net_pay: 4_800,
        ytd_gross_pay: 191_004.46,
        ytd_employee_deferrals: 19_739.24,
      },
      { asOf: new Date(2026, 11, 22) }
    );
    expect(q.gross_annual).toBeCloseTo(191_004.46, 2);
    expect(q.target_annual).toBeCloseTo(191_004.46 * 0.2, 2);
    expect(q.credited_annual).toBeCloseTo(19_739.24, 2);
    expect(q.credited_source).toBe('paystub_ytd');
  });
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
