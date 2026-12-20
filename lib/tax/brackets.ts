/**
 * Federal marginal bracket estimation — the only copy in the codebase.
 *
 * Previously this table existed twice (in `DayZeroIntake.tsx` and in
 * `api/telemetry/vision/route.ts`) with different inputs, so the same profile
 * produced two different brackets depending on which path ran.
 *
 * IMPORTANT: these are planning estimates, not tax advice. They ignore FICA,
 * state/local tax, NIIT, credits, and itemized deductions. Re-verify the table
 * against IRS Rev. Proc. for the current tax year before every filing season.
 */

export type FilingStatus = 'Single' | 'Married Filing Jointly' | 'Married Filing Separately' | 'Head of Household';

export const TAX_TABLE_YEAR = 2026;
export const TAX_TABLE_NOTE =
  'Federal income tax estimate only. Excludes FICA, state, local, NIIT, AMT, and credits.';

type Bracket = { upTo: number; rate: number };

/** Taxable-income upper bounds for each marginal rate (2026). */
const SINGLE: Bracket[] = [
  { upTo: 12_400, rate: 10 },
  { upTo: 50_400, rate: 12 },
  { upTo: 105_700, rate: 22 },
  { upTo: 201_775, rate: 24 },
  { upTo: 256_225, rate: 32 },
  { upTo: 640_600, rate: 35 },
  { upTo: Number.POSITIVE_INFINITY, rate: 37 },
];

const MARRIED_JOINT: Bracket[] = [
  { upTo: 24_800, rate: 10 },
  { upTo: 100_800, rate: 12 },
  { upTo: 211_400, rate: 22 },
  { upTo: 403_550, rate: 24 },
  { upTo: 512_450, rate: 32 },
  { upTo: 768_700, rate: 35 },
  { upTo: Number.POSITIVE_INFINITY, rate: 37 },
];

const MARRIED_SEPARATE: Bracket[] = [
  { upTo: 12_400, rate: 10 },
  { upTo: 50_400, rate: 12 },
  { upTo: 105_700, rate: 22 },
  { upTo: 201_775, rate: 24 },
  { upTo: 256_225, rate: 32 },
  { upTo: 384_350, rate: 35 },
  { upTo: Number.POSITIVE_INFINITY, rate: 37 },
];

const HEAD_OF_HOUSEHOLD: Bracket[] = [
  { upTo: 17_700, rate: 10 },
  { upTo: 67_450, rate: 12 },
  { upTo: 105_700, rate: 22 },
  { upTo: 201_750, rate: 24 },
  { upTo: 256_200, rate: 32 },
  { upTo: 640_600, rate: 35 },
  { upTo: Number.POSITIVE_INFINITY, rate: 37 },
];

const STANDARD_DEDUCTION: Record<FilingStatus, number> = {
  Single: 16_100,
  'Married Filing Jointly': 32_200,
  'Married Filing Separately': 16_100,
  'Head of Household': 24_150,
};

export function normalizeFilingStatus(raw: string | null | undefined): FilingStatus {
  const status = (raw || 'Single').toLowerCase();
  if (status.includes('joint') || status === 'married') return 'Married Filing Jointly';
  if (status.includes('separate')) return 'Married Filing Separately';
  if (status.includes('head')) return 'Head of Household';
  return 'Single';
}

function bracketsFor(status: FilingStatus): Bracket[] {
  switch (status) {
    case 'Married Filing Jointly':
      return MARRIED_JOINT;
    case 'Married Filing Separately':
      return MARRIED_SEPARATE;
    case 'Head of Household':
      return HEAD_OF_HOUSEHOLD;
    default:
      return SINGLE;
  }
}

export function standardDeductionFor(status: FilingStatus): number {
  return STANDARD_DEDUCTION[status];
}

export function estimateTaxableIncome({
  annualGross,
  annualBonus = 0,
  annualPreTaxDeductions = 0,
  filingStatus,
}: {
  annualGross: number;
  annualBonus?: number;
  annualPreTaxDeductions?: number;
  filingStatus: string | null | undefined;
}): number {
  const status = normalizeFilingStatus(filingStatus);
  return Math.max(
    0,
    toNumber(annualGross) +
      toNumber(annualBonus) -
      toNumber(annualPreTaxDeductions) -
      standardDeductionFor(status)
  );
}

/**
 * Returns the marginal rate (10–37) applied to the top of the user's taxable
 * income. `annualPreTaxDeductions` covers 401(k)/HSA sheltering.
 */
export function calculateMarginalBracket({
  annualGross,
  annualBonus = 0,
  annualPreTaxDeductions = 0,
  filingStatus,
}: {
  annualGross: number;
  annualBonus?: number;
  annualPreTaxDeductions?: number;
  filingStatus: string | null | undefined;
}): number {
  const taxableIncome = estimateTaxableIncome({
    annualGross,
    annualBonus,
    annualPreTaxDeductions,
    filingStatus,
  });
  const status = normalizeFilingStatus(filingStatus);

  for (const bracket of bracketsFor(status)) {
    if (taxableIncome <= bracket.upTo) return bracket.rate;
  }

  return 37;
}

/** Progressive federal income tax liability on taxable income (not AGI). */
export function estimateFederalIncomeTax(
  taxableIncome: number,
  filingStatus: string | null | undefined
): number {
  const income = Math.max(0, toNumber(taxableIncome));
  if (income <= 0) return 0;

  const brackets = bracketsFor(normalizeFilingStatus(filingStatus));
  let tax = 0;
  let prev = 0;

  for (const bracket of brackets) {
    const slice = Math.min(income, bracket.upTo) - prev;
    if (slice <= 0) break;
    tax += slice * (bracket.rate / 100);
    prev = bracket.upTo;
    if (income <= bracket.upTo) break;
  }

  return round2(tax);
}

function toNumber(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
