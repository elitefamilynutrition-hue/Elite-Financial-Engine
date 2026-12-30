import { describe, expect, it } from 'vitest';
import { netSurvivalSpend, sinkingFundCoversInsurance } from '@/lib/analytics/survival-netting';

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

describe('sinkingFundCoversInsurance', () => {
  it('detects vehicle insurance pads', () => {
    expect(
      sinkingFundCoversInsurance([
        { fund_name: 'Vehicle insurances', target_amount: 1800, recurring_schedule: 'Semi-Annual' },
      ])
    ).toBe(true);
    expect(
      sinkingFundCoversInsurance([
        { fund_name: 'Car registration', target_amount: 600, recurring_schedule: 'Annual' },
      ])
    ).toBe(false);
  });
});

describe('netSurvivalSpend', () => {
  it('nets same-merchant credit across accounts', () => {
    const result = netSurvivalSpend(
      [
        {
          id: 'out-1',
          amount: 1808,
          date: daysAgo(20),
          name: 'ROOT INSURANCE',
          merchant_name: 'Root Insurance',
          category: 'GENERAL_SERVICES_INSURANCE',
        },
        {
          id: 'cred-1',
          amount: -1808,
          date: daysAgo(18),
          name: 'ROOT INSURANCE REFUND',
          merchant_name: 'Root Insurance',
          category: 'INCOME_OTHER',
          account_id: 'amex',
        },
      ],
      []
    );
    expect(result.credit_netted).toBeGreaterThan(1800);
    expect(result.survival_spend).toBeLessThan(1);
  });

  it('suppresses insurer txs when insurance sinking pad exists', () => {
    const result = netSurvivalSpend(
      [
        {
          id: 'out-1',
          amount: 1808,
          date: daysAgo(10),
          name: 'ROOT INSURANCE',
          category: 'GENERAL_SERVICES_INSURANCE',
        },
        {
          id: 'out-2',
          amount: 200,
          date: daysAgo(5),
          name: 'SRP',
          category: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
        },
      ],
      [
        {
          fund_name: 'Vehicle insurances (Semi-Annual)',
          target_amount: 1600,
          recurring_schedule: 'Semi-Annual',
        },
      ]
    );
    expect(result.insurance_pad_active).toBe(true);
    expect(result.insurance_suppressed).toBeGreaterThan(1800);
    expect(result.survival_spend).toBe(200);
  });

  it('proposes uncertain amount-matched credit with different merchant label', () => {
    const result = netSurvivalSpend(
      [
        {
          id: 'out-1',
          amount: 500,
          date: daysAgo(12),
          name: 'ACME MEDICAL',
          category: 'MEDICAL_PRIMARY_CARE',
          transaction_intent: 'survival',
        },
        {
          id: 'cred-1',
          amount: -500,
          date: daysAgo(10),
          name: 'AMEX CREDIT PENDING',
          category: 'TRANSFER_IN_ACCOUNT_TRANSFER',
        },
      ],
      []
    );
    expect(result.proposals.length).toBeGreaterThan(0);
    expect(result.proposals[0]?.outflow_id).toBe('out-1');
    expect(result.proposals[0]?.credit_id).toBe('cred-1');
    expect(result.correlation_groups.length).toBeGreaterThan(0);
    expect(result.correlation_groups[0]?.candidates.length).toBeGreaterThan(0);
  });

  it('groups landlord Zelle rows and nets a half daycare reimbursement', () => {
    const result = netSurvivalSpend(
      [
        {
          id: 'rent-1',
          amount: 3000,
          date: daysAgo(20),
          name: 'Zelle payment to GEOFFREY GASCOIGNE JPM99d4x9wx0',
          category: 'RENT_AND_UTILITIES_RENT',
        },
        {
          id: 'rent-2',
          amount: 3000,
          date: daysAgo(5),
          name: 'Zelle payment to GEOFFREY GASCOIGNE JPM99d1s42cp',
          category: 'RENT_AND_UTILITIES_RENT',
        },
        {
          id: 'tle-1',
          amount: 1138,
          date: daysAgo(8),
          name: 'The Learning Experience',
          category: 'GENERAL_SERVICES_CHILDCARE',
          reimbursed_amount: 569,
        },
        {
          id: 'nicole-1',
          amount: -569,
          date: daysAgo(7),
          name: 'Zelle payment from NICOLE CANNELL JPM99zzzz111',
        },
      ],
      [],
      {
        reimbursements: [{ outflow_tx_id: 'tle-1', inflow_tx_id: 'nicole-1', amount: 569 }],
      }
    );
    const rent = result.merchant_nets.find((row) => row.merchant_key === 'geoffrey gascoigne');
    expect(rent?.count).toBe(2);
    expect(rent?.amount).toBe(6000);
    expect(result.survival_spend).toBe(6569);
  });

  it('hides proposals after whole-outflow dismissal', () => {
    const result = netSurvivalSpend(
      [
        {
          id: 'out-1',
          amount: 500,
          date: daysAgo(12),
          name: 'ACME MEDICAL',
          category: 'MEDICAL_PRIMARY_CARE',
          transaction_intent: 'survival',
        },
        {
          id: 'cred-1',
          amount: -500,
          date: daysAgo(10),
          name: 'AMEX CREDIT PENDING',
          category: 'TRANSFER_IN_ACCOUNT_TRANSFER',
        },
      ],
      [],
      { dismissals: [{ outflowId: 'out-1', creditId: null }] }
    );
    expect(result.correlation_groups.length).toBe(0);
    expect(result.proposals.length).toBe(0);
  });
});
