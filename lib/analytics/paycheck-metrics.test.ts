import { describe, expect, it } from 'vitest';
import { computePaycheckMetrics } from '@/lib/analytics/paycheck-metrics';

describe('computePaycheckMetrics', () => {
  it('computes true savings rate and tax drag from the latest stub', () => {
    const metrics = computePaycheckMetrics({
      pay_date: '2026-12-15',
      gross_pay: 5000,
      net_pay: 3200,
      pre_tax_401k: 400,
      post_tax_roth_401k: 100,
      hsa_contribution: 50,
      employer_401k_match: 200,
      federal_tax_withheld: 700,
      state_tax_withheld: 200,
      local_tax_withheld: 50,
      fica_medicare_tax: 382.5,
    });

    expect(metrics).not.toBeNull();
    expect(metrics?.payroll_saved).toBe(550);
    expect(metrics?.true_savings_rate_pct).toBeCloseTo(11, 5);
    expect(metrics?.wealth_capture_rate_pct).toBeCloseTo(15, 5);
    expect(metrics?.tax_withheld).toBeCloseTo(1332.5, 5);
    expect(metrics?.tax_drag_pct).toBeCloseTo(26.65, 5);
  });

  it('returns null when gross pay is missing', () => {
    expect(computePaycheckMetrics({ gross_pay: 0, pre_tax_401k: 100 })).toBeNull();
    expect(computePaycheckMetrics(null)).toBeNull();
  });
});
