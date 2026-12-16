import { describe, expect, it } from 'vitest';
import { computeWealthQuota } from '@/lib/analytics/wealth-quota';
import { computeWealthQuotaNextSteps } from '@/lib/analytics/wealth-quota-next-steps';

describe('computeWealthQuotaNextSteps', () => {
  it('flags when 20% target exceeds 2026 employee 401k cap and projects next step', () => {
    // Gross ~141700 → 20% = 28340 (user case)
    const stub = {
      pay_period_start: '2026-03-01',
      pay_period_end: '2026-03-16',
      gross_pay: 141_700 / 24,
      net_pay: 4_000,
      pre_tax_401k: 800,
      post_tax_roth_401k: 0,
      hsa_contribution: 0,
      employer_401k_match: 200,
    };
    const quota = computeWealthQuota(stub);
    expect(quota.target_annual).toBeCloseTo(28_340, 0);

    const steps = computeWealthQuotaNextSteps({
      quota,
      age: 35,
      ytdEmployeeDeferrals: 12_000,
      periodEmployeeDeferral: 800,
      healthPlanType: 'PPO',
      megaBackdoorEligible: false,
      traditionalIraBalance: 0,
      asOf: new Date(2026, 5, 15),
    });

    expect(steps.quota_exceeds_401k_cap).toBe(true);
    expect(steps.employee_401k_cap).toBe(24_500);
    expect(steps.overflow_to_taxable_path).toBeCloseTo(28_340 - 24_500, 0);
    expect(steps.projected_401k_max_date).toBeTruthy();
    expect(steps.next_vehicle).toBe('employee_401k');
    expect(steps.body.toLowerCase()).toContain('24,500');
  });

  it('routes to HSA after 401k is full when HDHP', () => {
    const stub = {
      pay_period_start: '2026-03-01',
      pay_period_end: '2026-03-16',
      gross_pay: 5_000,
      net_pay: 3_000,
      pre_tax_401k: 1_000,
      hsa_contribution: 100,
      employer_401k_match: 0,
    };
    const quota = computeWealthQuota(stub);
    const steps = computeWealthQuotaNextSteps({
      quota,
      age: 40,
      ytdEmployeeDeferrals: 24_500,
      periodEmployeeDeferral: 1_000,
      ytdHsa: 500,
      periodHsa: 100,
      healthPlanType: 'HDHP (HSA Eligible)',
      dependentsCount: 0,
      asOf: new Date(2026, 8, 1),
    });
    expect(steps.next_vehicle).toBe('hsa');
  });

  it('routes to mega backdoor when flagged and shelters full', () => {
    const stub = {
      pay_period_start: '2026-03-01',
      pay_period_end: '2026-03-16',
      gross_pay: 8_000,
      net_pay: 4_000,
      pre_tax_401k: 1_200,
      employer_401k_match: 0,
    };
    const quota = computeWealthQuota(stub);
    const steps = computeWealthQuotaNextSteps({
      quota,
      age: 35,
      ytdEmployeeDeferrals: 24_500,
      periodEmployeeDeferral: 1_200,
      healthPlanType: 'PPO',
      megaBackdoorEligible: true,
      asOf: new Date(2026, 9, 1),
    });
    expect(steps.next_vehicle).toBe('mega_backdoor');
  });
});
