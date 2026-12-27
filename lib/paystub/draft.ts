export interface PaystubDraft {
  pay_period_start: string;
  pay_period_end: string;
  pay_date: string;
  gross_pay: number;
  federal_tax_withheld: number;
  state_tax_withheld: number;
  local_tax_withheld: number;
  fica_medicare_tax: number;
  pre_tax_401k: number;
  post_tax_roth_401k: number;
  employer_401k_match: number;
  hsa_contribution: number;
  healthcare_premiums: number;
  net_pay: number;
  ytd_gross_pay: number | null;
  ytd_federal_tax_withheld: number | null;
  ytd_state_tax_withheld: number | null;
  ytd_local_tax_withheld: number | null;
  ytd_pre_tax_401k: number | null;
  ytd_healthcare_premiums: number | null;
  ytd_employee_deferrals: number | null;
  ytd_employer_match: number | null;
  ytd_hsa: number | null;
}

function money(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function optionalMoney(value: unknown): number | null {
  const n = money(value);
  return n > 0 ? n : null;
}

function isoDate(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fallback;
}

export function normalizePaystubDraft(
  raw: Record<string, unknown>,
  today = new Date().toISOString().split('T')[0]
): PaystubDraft {
  const payDate = isoDate(raw.pay_date, today);
  const ytdPreTax401k = optionalMoney(raw.ytd_pre_tax_401k);
  const ytdRoth401k = optionalMoney(raw.ytd_roth_401k);
  const ytdEmployee = Math.max(
    money(raw.ytd_employee_deferrals),
    (ytdPreTax401k || 0) + (ytdRoth401k || 0)
  );

  return {
    pay_period_start: isoDate(raw.pay_period_start, payDate),
    pay_period_end: isoDate(raw.pay_period_end, payDate),
    pay_date: payDate,
    gross_pay: money(raw.gross_pay),
    federal_tax_withheld: money(raw.federal_tax_withheld),
    state_tax_withheld: money(raw.state_tax_withheld),
    local_tax_withheld: money(raw.local_tax_withheld),
    fica_medicare_tax: money(raw.fica_medicare_tax),
    pre_tax_401k: money(raw.pre_tax_401k),
    post_tax_roth_401k: money(raw.post_tax_roth_401k ?? raw.post_tax_roth),
    employer_401k_match: money(raw.employer_401k_match),
    hsa_contribution: money(raw.hsa_contribution),
    healthcare_premiums: money(raw.healthcare_premiums),
    net_pay: money(raw.net_pay),
    ytd_gross_pay: optionalMoney(raw.ytd_gross_pay),
    ytd_federal_tax_withheld: optionalMoney(raw.ytd_federal_tax_withheld),
    ytd_state_tax_withheld: optionalMoney(raw.ytd_state_tax_withheld),
    ytd_local_tax_withheld: optionalMoney(raw.ytd_local_tax_withheld),
    ytd_pre_tax_401k: ytdPreTax401k,
    ytd_healthcare_premiums: optionalMoney(raw.ytd_healthcare_premiums),
    ytd_employee_deferrals: ytdEmployee > 0 ? ytdEmployee : null,
    ytd_employer_match: optionalMoney(raw.ytd_employer_match),
    ytd_hsa: optionalMoney(raw.ytd_hsa),
  };
}

export function validatePaystubDraft(draft: PaystubDraft): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.pay_date)) return 'Pay date must be YYYY-MM-DD.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.pay_period_start)) return 'Pay period start must be YYYY-MM-DD.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.pay_period_end)) return 'Pay period end must be YYYY-MM-DD.';
  if (!(draft.gross_pay > 0)) return 'Gross pay must be greater than zero.';
  if (draft.net_pay < 0) return 'Net pay cannot be negative.';
  return null;
}
