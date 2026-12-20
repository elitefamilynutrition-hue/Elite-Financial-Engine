import { describe, expect, it } from 'vitest';
import {
  CONTRIBUTION_LIMITS_YEAR,
  LIMITS_2026,
  computeContributionRoom,
  employee401kLimit,
  hsaLimit,
} from '@/lib/tax/contribution-limits';

describe('employee401kLimit', () => {
  it('uses 2026 elective deferral without catch-up under 50', () => {
    expect(employee401kLimit(35)).toBe(LIMITS_2026.employee_401k_deferral);
    expect(employee401kLimit(35)).toBe(24_500);
  });

  it('adds age-50 catch-up', () => {
    expect(employee401kLimit(50)).toBe(24_500 + 8_000);
  });

  it('uses higher catch-up for ages 60–63', () => {
    expect(employee401kLimit(62, 2026)).toBe(24_500 + 11_250);
  });

  it('supports 2027 IRS ceilings via taxYear', () => {
    expect(employee401kLimit(35, 2027)).toBe(25_500);
    expect(employee401kLimit(50, 2027)).toBe(25_500 + 8_500);
    expect(employee401kLimit(62, 2027)).toBe(25_500 + 11_750);
    expect(hsaLimit('self', 35, 2027)).toBe(4_500);
    expect(hsaLimit('family', 35, 2027)).toBe(9_000);
  });
});

describe('computeContributionRoom', () => {
  it('excludes employer match from 402(g) room (ytd is employee-only)', () => {
    const room = computeContributionRoom({
      age: 35,
      ytdEmployeeDeferrals: 10_000,
      periodEmployeeDeferral: 500,
      periodsPerYear: 24,
      asOf: new Date(2026, 5, 15),
    });
    expect(room.tax_year).toBe(CONTRIBUTION_LIMITS_YEAR);
    expect(room.employee_401k.limit).toBe(24_500);
    expect(room.employee_401k.remaining).toBe(14_500);
    expect(room.employee_401k.projected_max_date).toBeTruthy();
    expect(room.note.toLowerCase()).toContain('employer match');
  });

  it('exposes HSA room only for HDHP', () => {
    const none = computeContributionRoom({ age: 35, healthPlanType: 'PPO' });
    expect(none.hsa).toBeNull();

    const hdhp = computeContributionRoom({
      age: 35,
      healthPlanType: 'HDHP (HSA Eligible)',
      dependentsCount: 0,
      ytdHsa: 1_000,
    });
    expect(hdhp.hsa?.limit).toBe(LIMITS_2026.hsa_self);
    expect(hdhp.hsa?.remaining).toBe(3_400);
  });

  it('uses family HSA ceiling with dependents', () => {
    expect(hsaLimit('family', 40)).toBe(LIMITS_2026.hsa_family);
  });
});
