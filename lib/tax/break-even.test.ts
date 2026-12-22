import { describe, expect, it } from 'vitest';
import { computeTaxBreakEven } from '@/lib/tax/break-even';
import { estimateFederalIncomeTax, TAX_TABLE_YEAR } from '@/lib/tax/brackets';
import { estimateStateIncomeTax } from '@/lib/tax/state-tax';

describe('estimateFederalIncomeTax', () => {
  it('taxes progressive slices for 2026', () => {
    // First $12,400 @ 10% = 1,240; next to 50,400 @ 12%
    const tax = estimateFederalIncomeTax(20_000, 'Single');
    expect(tax).toBeCloseTo(12_400 * 0.1 + (20_000 - 12_400) * 0.12, 0);
  });
});

describe('estimateStateIncomeTax', () => {
  it('models AZ flat and TX zero', () => {
    expect(estimateStateIncomeTax('AZ', 100_000)).toMatchObject({
      modeled: true,
      tax: 2_500,
    });
    expect(estimateStateIncomeTax('TX', 100_000)).toMatchObject({
      modeled: true,
      tax: 0,
    });
  });

  it('returns unmodeled for unknown states', () => {
    const r = estimateStateIncomeTax('MT', 50_000);
    expect(r.modeled).toBe(false);
  });
});

describe('computeTaxBreakEven', () => {
  it('computes gap and extra per remaining paycheck when under-withheld', () => {
    const result = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 6_000,
        net_pay: 4_000,
        pre_tax_401k: 500,
        hsa_contribution: 0,
        federal_tax_withheld: 200,
        state_tax_withheld: 50,
      },
      annualBonus: 0,
      filingStatus: 'Single',
      stateOfResidence: 'AZ',
      priorYearFederalTax: 18_000,
      asOf: new Date(2026, 5, 15),
    });

    expect(result.tax_year).toBe(TAX_TABLE_YEAR);
    expect(result.liability_annual).toBeGreaterThan(0);
    expect(result.withheld_projected_eoy).toBe(24 * (200 + 50));
    expect(result.gap_to_break_even).toBe(
      Math.round((result.liability_annual - result.withheld_projected_eoy) * 100) / 100
    );
    if (result.gap_to_break_even > 0) {
      expect(result.extra_per_paycheck).toBeGreaterThan(0);
      expect(result.on_track).toBe(false);
    }
    expect(result.safe_harbor_target).toBe(18_000); // under 110% threshold proxy
    expect(result.state_modeled).toBe(true);
  });

  it('marks on_track when projected withhold covers liability', () => {
    const result = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 3_000,
        net_pay: 2_200,
        pre_tax_401k: 400,
        federal_tax_withheld: 800,
        state_tax_withheld: 100,
      },
      filingStatus: 'Single',
      stateOfResidence: 'TX',
      asOf: new Date(2026, 2, 1),
    });
    expect(result.on_track).toBe(true);
    expect(result.extra_per_paycheck).toBe(0);
  });

  it('adds NYC local wage tax and credits local_tax_withheld', () => {
    const without = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 5_000,
        net_pay: 3_200,
        pre_tax_401k: 400,
        federal_tax_withheld: 600,
        state_tax_withheld: 200,
      },
      filingStatus: 'Single',
      stateOfResidence: 'NY',
      asOf: new Date(2026, 5, 1),
    });
    const withLocal = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 5_000,
        net_pay: 3_200,
        pre_tax_401k: 400,
        federal_tax_withheld: 600,
        state_tax_withheld: 200,
        local_tax_withheld: 150,
      },
      filingStatus: 'Single',
      stateOfResidence: 'NY',
      city: 'New York',
      postalCode: '10001',
      asOf: new Date(2026, 5, 1),
    });
    expect(withLocal.local_modeled).toBe(true);
    expect(withLocal.local_liability).toBeGreaterThan(0);
    expect(withLocal.liability_annual).toBeGreaterThan(without.liability_annual);
    expect(withLocal.withheld_local_per_period).toBe(150);
    expect(withLocal.withheld_projected_eoy).toBe(24 * (600 + 200 + 150));
  });

  it('applies 110% safe-harbor rule when prior-year AGI exceeds $150k ($75k MFS)', () => {
    const highAgi = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 8_000,
        net_pay: 5_000,
        federal_tax_withheld: 1_000,
      },
      filingStatus: 'Single',
      stateOfResidence: 'TX',
      priorYearFederalTax: 20_000,
      priorYearAgi: 180_000,
      asOf: new Date(2026, 5, 1),
    });
    expect(highAgi.safe_harbor_target).toBe(22_000);

    const mfsHigh = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-03-01',
        pay_period_end: '2026-03-16',
        gross_pay: 4_000,
        net_pay: 2_800,
        federal_tax_withheld: 500,
      },
      filingStatus: 'Married Filing Separately',
      stateOfResidence: 'TX',
      priorYearFederalTax: 10_000,
      priorYearAgi: 80_000,
      asOf: new Date(2026, 5, 1),
    });
    expect(mfsHigh.safe_harbor_target).toBe(11_000);
  });

  it('grounds year-end break-even in actual paystub YTD when printed (0 paychecks remaining)', () => {
    const result = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-12-01',
        pay_period_end: '2026-12-16',
        pay_date: '2026-12-22',
        gross_pay: 7_500,
        net_pay: 4_800,
        pre_tax_401k: 0,
        post_tax_roth_401k: 500,
        federal_tax_withheld: 1_200,
        state_tax_withheld: 160,
        ytd_gross_pay: 191_004.46,
        ytd_federal_tax_withheld: 30_500.24,
        ytd_state_tax_withheld: 4_005.58,
        ytd_pre_tax_401k: 14_448.61,
      },
      annualBonus: 20_000, // should not double-count on top of ytd_gross_pay
      filingStatus: 'Single',
      stateOfResidence: 'AZ',
      asOf: new Date(2026, 11, 22),
    });

    expect(result.using_ytd).toBe(true);
    expect(result.periods_remaining_est).toBe(0);
    expect(result.gross_annual).toBeCloseTo(191_004.46, 2);
    expect(result.pre_tax_shelters_annual).toBeCloseTo(14_448.61, 2);
    expect(result.withheld_ytd_est).toBeCloseTo(34_505.82, 2);
    expect(result.withheld_projected_eoy).toBeCloseTo(34_505.82, 2);
    // Federal ($31,107.40) + AZ 2.5% ($4,011.40) = $35,118.80 vs $34,505.82 withheld -> $612.98 gap
    expect(result.gap_to_break_even).toBeCloseTo(612.98, 0);
    expect(result.extra_per_paycheck).toBe(0);
    expect(result.body).toContain('Grounded in paystub YTD');
  });

  it('includes pre-tax healthcare premiums and projects YTD + remaining paychecks mid-year', () => {
    const result = computeTaxBreakEven({
      stub: {
        pay_period_start: '2026-06-01',
        pay_period_end: '2026-06-16',
        gross_pay: 5_000,
        pre_tax_401k: 500,
        healthcare_premiums: 200,
        federal_tax_withheld: 700,
        state_tax_withheld: 100,
        ytd_gross_pay: 70_000,
        ytd_pre_tax_401k: 6_000,
        ytd_healthcare_premiums: 2_400,
        ytd_federal_tax_withheld: 10_000,
        ytd_state_tax_withheld: 1_400,
      },
      filingStatus: 'Single',
      stateOfResidence: 'AZ',
      asOf: new Date(2026, 5, 15),
    });

    expect(result.using_ytd).toBe(true);
    expect(result.periods_remaining_est).toBeGreaterThan(0);
    expect(result.gross_annual).toBe(70_000 + 5_000 * result.periods_remaining_est);
    expect(result.pre_tax_shelters_annual).toBe(
      6_000 + 2_400 + (500 + 200) * result.periods_remaining_est
    );
    expect(result.withheld_projected_eoy).toBe(
      10_000 + 1_400 + (700 + 100) * result.periods_remaining_est
    );
  });
});

