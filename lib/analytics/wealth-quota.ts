/**
 * The 20% Gross Wealth Quota and the paystub-derived inflow numbers.
 *
 * Credited wealth prefers institution / paystub calendar YTD (Fidelity,
 * Vanguard, etc.) when present so Upstream Credited matches the plan
 * statement. Otherwise it annualizes the latest paycheck — including
 * employer match — by inferred pay frequency.
 */

export const WEALTH_QUOTA_RATE = 0.2;

export type WealthCreditSource = 'none' | 'run_rate' | 'paystub_ytd' | 'institution_ytd';

export interface Paystub {
  pay_period_start?: string | null;
  pay_period_end?: string | null;
  pay_date?: string | null;
  gross_pay: number | string | null;
  net_pay?: number | string | null;
  pre_tax_401k?: number | string | null;
  post_tax_roth_401k?: number | string | null;
  hsa_contribution?: number | string | null;
  employer_401k_match?: number | string | null;
  healthcare_premiums?: number | string | null;
  other_deductions?: number | string | null;
  federal_tax_withheld?: number | string | null;
  state_tax_withheld?: number | string | null;
  local_tax_withheld?: number | string | null;
  /** Calendar YTD employee 401k/Roth deferrals from the stub (when printed). */
  ytd_employee_deferrals?: number | string | null;
  /** Calendar YTD employer match from the stub (when printed). */
  ytd_employer_match?: number | string | null;
  /** Calendar YTD HSA from the stub (when printed). */
  ytd_hsa?: number | string | null;
  /** Calendar YTD gross pay from the stub (when printed). */
  ytd_gross_pay?: number | string | null;
  /** Calendar YTD federal income tax withheld from the stub (when printed). */
  ytd_federal_tax_withheld?: number | string | null;
  /** Calendar YTD state income tax withheld from the stub (when printed). */
  ytd_state_tax_withheld?: number | string | null;
  /** Calendar YTD local/city income tax withheld from the stub (when printed). */
  ytd_local_tax_withheld?: number | string | null;
  /** Calendar YTD traditional (pre-tax) 401k deferrals from the stub (excluding Roth). */
  ytd_pre_tax_401k?: number | string | null;
  /** Calendar YTD pre-tax healthcare/dental/vision premiums from the stub. */
  ytd_healthcare_premiums?: number | string | null;
}

export interface InstitutionYtd {
  employee?: number | string | null;
  employer?: number | string | null;
  hsa?: number | string | null;
  asOf?: string | null;
  source?: string | null;
}

export interface WealthQuotaOptions {
  fallbackAnnualSalary?: number;
  /** Manual / synced Fidelity–Vanguard YTD (wins over paystub YTD). */
  institutionYtd?: InstitutionYtd | null;
  /** Reference date for months remaining (defaults to now). */
  asOf?: Date;
}

export interface WealthQuotaResult {
  periods_per_year: number;
  gross_annual: number;
  gross_monthly: number;
  target_annual: number;
  target_monthly: number;
  credited_annual: number;
  credited_monthly: number;
  remaining_annual: number;
  remaining_monthly: number;
  net_monthly_inflow: number;
  credited_source: WealthCreditSource;
  employee_credited_annual: number;
  employer_credited_annual: number;
  hsa_credited_annual: number;
  months_remaining_in_year: number;
  institution_source: string | null;
  institution_as_of: string | null;
}

/**
 * Infers how many paychecks a year the user receives from the pay period length.
 * Falls back to 24 (semi-monthly) only when the dates are unusable.
 */
export function inferPeriodsPerYear(stub: Paystub): number {
  const start = stub.pay_period_start ? new Date(stub.pay_period_start).getTime() : NaN;
  const end = stub.pay_period_end ? new Date(stub.pay_period_end).getTime() : NaN;

  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 24;
  }

  const periodDays = Math.max(1, Math.round((end - start) / 86_400_000));

  if (periodDays <= 8) return 52; // weekly
  if (periodDays <= 14) return 26; // bi-weekly
  if (periodDays >= 27) return 12; // monthly
  return 24; // semi-monthly
}

export function monthsRemainingInYear(asOf: Date = new Date()): number {
  const monthIndex = asOf.getMonth(); // 0–11
  return Math.max(1, 12 - monthIndex);
}

function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d.getTime() - start.getTime()) / 86_400_000);
}

/** Remaining pay periods in the calendar year from `asOf` (0 near Dec 31). */
export function periodsRemainingInYear(periodsPerYear: number, asOf: Date = new Date()): number {
  if (periodsPerYear <= 0) return 0;
  const daysLeft = Math.max(0, 365 - dayOfYear(asOf));
  return Math.max(0, Math.floor(daysLeft / (365 / periodsPerYear)));
}

function ytdBundle(
  employee: number,
  employer: number,
  hsa: number
): { employee: number; employer: number; hsa: number; total: number } | null {
  const total = employee + employer + hsa;
  if (total <= 0) return null;
  return { employee, employer, hsa, total };
}

/**
 * @param stub Latest paystub (or null)
 * @param fallbackOrOptions Annual salary fallback, or full options bag
 */
export function computeWealthQuota(
  stub: Paystub | null,
  fallbackOrOptions: number | WealthQuotaOptions = 0
): WealthQuotaResult {
  const options: WealthQuotaOptions =
    typeof fallbackOrOptions === 'number'
      ? { fallbackAnnualSalary: fallbackOrOptions }
      : fallbackOrOptions ?? {};

  const asOf = options.asOf ?? new Date();
  const monthsLeft = monthsRemainingInYear(asOf);
  const empty = (grossAnnual: number): WealthQuotaResult => {
    const targetAnnual = grossAnnual * WEALTH_QUOTA_RATE;
    return {
      periods_per_year: 0,
      gross_annual: round2(grossAnnual),
      gross_monthly: round2(grossAnnual / 12),
      target_annual: round2(targetAnnual),
      target_monthly: round2(targetAnnual / 12),
      credited_annual: 0,
      credited_monthly: 0,
      remaining_annual: round2(targetAnnual),
      remaining_monthly: round2(targetAnnual / 12),
      net_monthly_inflow: 0,
      credited_source: 'none',
      employee_credited_annual: 0,
      employer_credited_annual: 0,
      hsa_credited_annual: 0,
      months_remaining_in_year: monthsLeft,
      institution_source: null,
      institution_as_of: null,
    };
  };

  if (!stub) {
    return empty(num(options.fallbackAnnualSalary));
  }

  const periods = inferPeriodsPerYear(stub);
  const periodsRemaining = periodsRemainingInYear(periods, asOf);
  const ytdGross = num(stub.ytd_gross_pay);
  // Ground annual gross in actual YTD + remaining paychecks when printed on the stub
  // so Wealth Quota and Tax Break-Even always agree on the same annual income basis.
  const grossAnnual =
    ytdGross > 0
      ? ytdGross + num(stub.gross_pay) * periodsRemaining
      : num(stub.gross_pay) * periods;
  const targetAnnual = grossAnnual * WEALTH_QUOTA_RATE;

  const institution = ytdBundle(
    num(options.institutionYtd?.employee),
    num(options.institutionYtd?.employer),
    num(options.institutionYtd?.hsa)
  );
  const paystubYtd = ytdBundle(
    num(stub.ytd_employee_deferrals),
    num(stub.ytd_employer_match),
    num(stub.ytd_hsa)
  );

  let creditedSource: WealthCreditSource = 'run_rate';
  let employee = 0;
  let employer = 0;
  let hsa = 0;
  let institutionSource: string | null = null;
  let institutionAsOf: string | null = null;

  if (institution) {
    creditedSource = 'institution_ytd';
    employee = institution.employee;
    employer = institution.employer;
    hsa = institution.hsa;
    institutionSource = options.institutionYtd?.source?.trim() || 'Institution';
    institutionAsOf = options.institutionYtd?.asOf || null;
  } else if (paystubYtd) {
    creditedSource = 'paystub_ytd';
    employee = paystubYtd.employee;
    employer = paystubYtd.employer;
    hsa = paystubYtd.hsa;
    institutionAsOf = stub.pay_date || stub.pay_period_end || null;
  } else {
    employee = (num(stub.pre_tax_401k) + num(stub.post_tax_roth_401k)) * periods;
    employer = num(stub.employer_401k_match) * periods;
    hsa = num(stub.hsa_contribution) * periods;
  }

  const creditedAnnual = employee + employer + hsa;
  const remainingAnnual = Math.max(0, targetAnnual - creditedAnnual);
  const useCatchUpPace = creditedSource === 'institution_ytd' || creditedSource === 'paystub_ytd';

  return {
    periods_per_year: periods,
    gross_annual: round2(grossAnnual),
    gross_monthly: round2(grossAnnual / 12),
    target_annual: round2(targetAnnual),
    target_monthly: round2(targetAnnual / 12),
    credited_annual: round2(creditedAnnual),
    credited_monthly: round2(creditedAnnual / 12),
    remaining_annual: round2(remainingAnnual),
    remaining_monthly: round2(
      useCatchUpPace ? remainingAnnual / monthsLeft : remainingAnnual / 12
    ),
    net_monthly_inflow: round2((num(stub.net_pay) * periods) / 12),
    credited_source: creditedSource,
    employee_credited_annual: round2(employee),
    employer_credited_annual: round2(employer),
    hsa_credited_annual: round2(hsa),
    months_remaining_in_year: monthsLeft,
    institution_source: institutionSource,
    institution_as_of: institutionAsOf,
  };
}

/** Build institution YTD options from a financial profile row. */
export function institutionYtdFromProfile(
  profile: {
    retirement_ytd_employee?: number | string | null;
    retirement_ytd_employer?: number | string | null;
    retirement_ytd_hsa?: number | string | null;
    retirement_ytd_as_of?: string | null;
    retirement_ytd_source?: string | null;
  } | null
    | undefined
): InstitutionYtd | null {
  if (!profile) return null;
  const employee = num(profile.retirement_ytd_employee);
  const employer = num(profile.retirement_ytd_employer);
  const hsa = num(profile.retirement_ytd_hsa);
  if (employee + employer + hsa <= 0) return null;
  return {
    employee,
    employer,
    hsa,
    asOf: profile.retirement_ytd_as_of ?? null,
    source: profile.retirement_ytd_source ?? null,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
