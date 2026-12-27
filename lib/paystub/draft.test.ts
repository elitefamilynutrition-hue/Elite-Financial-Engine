import { describe, expect, it } from 'vitest';
import { normalizePaystubDraft, validatePaystubDraft } from '@/lib/paystub/draft';

describe('normalizePaystubDraft', () => {
  it('fills missing dates from pay date and sums Traditional + Roth YTD', () => {
    const draft = normalizePaystubDraft(
      {
        pay_date: '2026-12-15',
        gross_pay: '5000',
        net_pay: 3200,
        ytd_pre_tax_401k: 4000,
        ytd_roth_401k: 1000,
      },
      '2026-12-27'
    );

    expect(draft.pay_period_start).toBe('2026-12-15');
    expect(draft.gross_pay).toBe(5000);
    expect(draft.ytd_employee_deferrals).toBe(5000);
  });
});

describe('validatePaystubDraft', () => {
  it('rejects a stub with no gross pay', () => {
    const draft = normalizePaystubDraft({ pay_date: '2026-12-15', gross_pay: 0 });
    expect(validatePaystubDraft(draft)).toMatch(/Gross pay/);
  });
});
