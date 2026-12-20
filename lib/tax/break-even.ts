/**
 * Year-end tax break-even: estimated liability vs projected withholding.
 * Educational planning only — not a substitute for a tax pro or IRS tools.
 */

import {
  TAX_TABLE_NOTE,
  calculateMarginalBracket,
  estimateFederalIncomeTax,
  estimateTaxableIncome,
  getFederalTaxTable,
  normalizeFilingStatus,
} from '@/lib/tax/brackets';
import { estimateStateIncomeTax } from '@/lib/tax/state-tax';
import { estimateLocalIncomeTax } from '@/lib/tax/local-tax';
import { inferPeriodsPerYear, type Paystub } from '@/lib/analytics/wealth-quota';

export interface TaxBreakEvenInput {
  stub: Paystub | null;
  annualGrossSalary?: number | string | null;
  annualBonus?: number | string | null;
  filingStatus?: string | null;
  stateOfResidence?: string | null;
  city?: string | null;
  postalCode?: string | null;
  /** Prior-year total federal income tax (Form 1040) for safe-harbor coaching. */
  priorYearFederalTax?: number | string | null;
  /** Prior-year AGI (Form 1040 line 11) for IRS 100%/110% safe-harbor rule. */
  priorYearAgi?: number | string | null;
  asOf?: Date;
}

export interface TaxBreakEvenResult {
  tax_year: number;
  note: string;
  gross_annual: number;
  pre_tax_shelters_annual: number;
  taxable_income_est: number;
  marginal_bracket_pct: number;
  federal_liability: number;
  state_liability: number;
  local_liability: number;
  state_modeled: boolean;
  local_modeled: boolean;
  state_note: string | null;
  local_note: string | null;
  liability_annual: number;
  periods_per_year: number;
  periods_elapsed_est: number;
  periods_remaining_est: number;
  withheld_federal_per_period: number;
  withheld_state_per_period: number;
  withheld_local_per_period: number;
  withheld_ytd_est: number;
  withheld_projected_eoy: number;
  gap_to_break_even: number;
  extra_per_paycheck: number;
  on_track: boolean;
  safe_harbor_target: number | null;
  safe_harbor_met_projected: boolean | null;
  headline: string;
  body: string;
}

function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 0);
  const diff = d.getTime() - start.getTime();
  return Math.floor(diff / 86_400_000);
}

export function computeTaxBreakEven(input: TaxBreakEvenInput): TaxBreakEvenResult {
  const asOf = input.asOf ?? new Date();
  const taxYear = getFederalTaxTable(asOf.getFullYear()).year;
  const stub = input.stub;
  const periods = stub ? inferPeriodsPerYear(stub) : 24;

  const grossAnnual = stub
    ? num(stub.gross_pay) * periods
    : num(input.annualGrossSalary);
  const bonus = num(input.annualBonus);

  const preTaxPerPeriod =
    num(stub?.pre_tax_401k) + num(stub?.hsa_contribution);
  const preTaxAnnual = preTaxPerPeriod * periods;

  const taxable = estimateTaxableIncome({
    annualGross: grossAnnual,
    annualBonus: bonus,
    annualPreTaxDeductions: preTaxAnnual,
    filingStatus: input.filingStatus,
    taxYear,
  });

  const marginal = calculateMarginalBracket({
    annualGross: grossAnnual,
    annualBonus: bonus,
    annualPreTaxDeductions: preTaxAnnual,
    filingStatus: input.filingStatus,
    taxYear,
  });

  const federal = estimateFederalIncomeTax(taxable, input.filingStatus, taxYear);
  const stateEst = estimateStateIncomeTax(input.stateOfResidence, taxable);
  const stateTax = stateEst.modeled ? stateEst.tax : 0;

  // Local wage taxes usually hit wages (often after pre-tax deferrals), not federal taxable.
  const wageProxy = Math.max(0, grossAnnual + bonus - preTaxAnnual);
  const localEst = estimateLocalIncomeTax({
    stateOfResidence: input.stateOfResidence,
    city: input.city,
    postalCode: input.postalCode,
    wageProxy,
    filingStatus: input.filingStatus,
  });
  const localTax = localEst.modeled ? localEst.tax : 0;

  const liability = round2(federal + stateTax + localTax);

  const fedPer = num(stub?.federal_tax_withheld);
  const statePer = num(stub?.state_tax_withheld);
  const localPer = num(stub?.local_tax_withheld);

  const yearFrac = Math.min(1, Math.max(0.02, dayOfYear(asOf) / 365));
  const periodsElapsed = Math.max(1, Math.round(periods * yearFrac));
  const periodsRemaining = Math.max(0, periods - periodsElapsed);

  const perPeriodTotal = fedPer + statePer + localPer;
  const withheldYtd = round2(perPeriodTotal * periodsElapsed);
  const withheldEoy = round2(perPeriodTotal * periods);
  const gap = round2(liability - withheldEoy);
  const extraPer =
    periodsRemaining > 0 && gap > 0 ? round2(gap / periodsRemaining) : 0;

  const prior = num(input.priorYearFederalTax);
  const priorAgi = num(input.priorYearAgi);
  const filingNorm = normalizeFilingStatus(input.filingStatus);
  const agiThreshold = filingNorm === 'Married Filing Separately' ? 75_000 : 150_000;
  // IRS safe harbor: 110% of prior-year federal tax if prior-year AGI > $150k ($75k MFS), else 100%.
  const use110 = priorAgi > agiThreshold;
  const safeHarbor = prior > 0 ? round2(prior * (use110 ? 1.1 : 1.0)) : null;
  const fedWithheldEoy = round2(fedPer * periods);
  const safeHarborMet =
    safeHarbor == null ? null : fedWithheldEoy >= safeHarbor;

  const onTrack = gap <= 0;

  const localNote = localEst.modeled
    ? `${localEst.locality} ~${localEst.rate_pct}% (${localEst.method})`
    : localEst.reason;

  let headline: string;
  let body: string;

  if (grossAnnual <= 0) {
    headline = 'Need paystub or salary for tax break-even';
    body =
      'Upload a paystub so we can project federal (+ state/local when modeled) liability against paycheck withholding.';
  } else if (onTrack) {
    headline = 'Projected withholding covers estimated liability';
    body = `Est. ${taxYear} liability ~$${Math.round(liability).toLocaleString('en-US')} vs ~$${Math.round(withheldEoy).toLocaleString('en-US')} withheld by year-end at current paycheck rates.${
      stateEst.modeled ? '' : ` ${stateEst.reason}.`
    }${localEst.modeled ? ` Local: ${localEst.locality}.` : ` ${localEst.reason}.`} Still verify before filing — credits and FICA are excluded.`;
  } else {
    headline = `Short ~$${Math.round(gap).toLocaleString('en-US')} vs estimated tax`;
    body = `To break even by Dec 31, add about $${Math.round(extraPer).toLocaleString('en-US')} withholding per remaining paycheck (${periodsRemaining} left), or make estimated payments.${
      safeHarbor
        ? ` Safe-harbor target from prior-year tax: ~$${Math.round(safeHarbor).toLocaleString('en-US')}${
            safeHarborMet ? ' (projected met)' : ' (not yet met on current pace)'
          }.`
        : ' Enter prior-year federal tax in Settings for safe-harbor coaching.'
    }${stateEst.modeled ? '' : ` ${stateEst.reason}.`}${
      localEst.modeled ? ` Includes ${localEst.locality} local estimate.` : ` ${localEst.reason}.`
    } Educational estimate only.`;
  }

  return {
    tax_year: taxYear,
    note: `${TAX_TABLE_NOTE} Local tax uses a curated city/ZIP table when available.`,
    gross_annual: round2(grossAnnual),
    pre_tax_shelters_annual: round2(preTaxAnnual),
    taxable_income_est: round2(taxable),
    marginal_bracket_pct: marginal,
    federal_liability: round2(federal),
    state_liability: round2(stateTax),
    local_liability: round2(localTax),
    state_modeled: stateEst.modeled,
    local_modeled: localEst.modeled,
    state_note: stateEst.modeled
      ? `${stateEst.state} (${stateEst.method})`
      : stateEst.reason,
    local_note: localNote,
    liability_annual: liability,
    periods_per_year: periods,
    periods_elapsed_est: periodsElapsed,
    periods_remaining_est: periodsRemaining,
    withheld_federal_per_period: round2(fedPer),
    withheld_state_per_period: round2(statePer),
    withheld_local_per_period: round2(localPer),
    withheld_ytd_est: withheldYtd,
    withheld_projected_eoy: withheldEoy,
    gap_to_break_even: gap,
    extra_per_paycheck: extraPer,
    on_track: onTrack,
    safe_harbor_target: safeHarbor,
    safe_harbor_met_projected: safeHarborMet,
    headline,
    body,
  };
}
