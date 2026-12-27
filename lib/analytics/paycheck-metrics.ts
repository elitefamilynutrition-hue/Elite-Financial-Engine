export interface PaycheckStubInput {
  pay_date?: string | null;
  gross_pay?: number | string | null;
  net_pay?: number | string | null;
  pre_tax_401k?: number | string | null;
  post_tax_roth_401k?: number | string | null;
  hsa_contribution?: number | string | null;
  employer_401k_match?: number | string | null;
  federal_tax_withheld?: number | string | null;
  state_tax_withheld?: number | string | null;
  local_tax_withheld?: number | string | null;
  fica_medicare_tax?: number | string | null;
}

export interface PaycheckMetrics {
  pay_date: string | null;
  gross_pay: number;
  net_pay: number;
  payroll_saved: number;
  employer_match: number;
  wealth_captured: number;
  true_savings_rate_pct: number | null;
  wealth_capture_rate_pct: number | null;
  tax_withheld: number;
  tax_drag_pct: number | null;
  federal_tax: number;
  state_tax: number;
  local_tax: number;
  fica_medicare_tax: number;
}

function money(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function pct(part: number, whole: number): number | null {
  if (!(whole > 0)) return null;
  return (part / whole) * 100;
}

/**
 * Paycheck-level savings and tax drag from the latest confirmed stub.
 * True savings rate counts employee 401(k) + Roth 401(k) + HSA against gross.
 * Employer match is reported separately as captured wealth, not employee savings.
 */
export function computePaycheckMetrics(stub: PaycheckStubInput | null | undefined): PaycheckMetrics | null {
  if (!stub) return null;

  const gross = money(stub.gross_pay);
  if (!(gross > 0)) return null;

  const preTax401k = money(stub.pre_tax_401k);
  const roth401k = money(stub.post_tax_roth_401k);
  const hsa = money(stub.hsa_contribution);
  const employerMatch = money(stub.employer_401k_match);
  const federal = money(stub.federal_tax_withheld);
  const state = money(stub.state_tax_withheld);
  const local = money(stub.local_tax_withheld);
  const fica = money(stub.fica_medicare_tax);
  const payrollSaved = preTax401k + roth401k + hsa;
  const taxWithheld = federal + state + local + fica;

  return {
    pay_date: stub.pay_date ?? null,
    gross_pay: gross,
    net_pay: money(stub.net_pay),
    payroll_saved: payrollSaved,
    employer_match: employerMatch,
    wealth_captured: payrollSaved + employerMatch,
    true_savings_rate_pct: pct(payrollSaved, gross),
    wealth_capture_rate_pct: pct(payrollSaved + employerMatch, gross),
    tax_withheld: taxWithheld,
    tax_drag_pct: pct(taxWithheld, gross),
    federal_tax: federal,
    state_tax: state,
    local_tax: local,
    fica_medicare_tax: fica,
  };
}
