/**
 * Federal income-tax brackets & standard deductions — keyed by tax year so
 * upcoming tax years (e.g. 2027 released in Oct/Nov) can be added via PR
 * without altering current-year calculations before Jan 1.
 *
 * IMPORTANT: planning estimates only, not tax advice. Excludes FICA,
 * state/local tax, NIIT, AMT, credits, and itemized deductions.
 */

export type FilingStatus =
  | 'Single'
  | 'Married Filing Jointly'
  | 'Married Filing Separately'
  | 'Head of Household';

export type Bracket = { upTo: number; rate: number };

export interface FederalTaxTable {
  year: number;
  source: string;
  standardDeduction: Record<FilingStatus, number>;
  brackets: Record<FilingStatus, Bracket[]>;
}

/**
 * Tax year 2026 — IRS Rev. Proc. 2025-32 (section 4.01).
 */
const TABLE_2026: FederalTaxTable = {
  year: 2026,
  source: 'IRS Rev. Proc. 2025-32',
  standardDeduction: {
    Single: 16_100,
    'Married Filing Jointly': 32_200,
    'Married Filing Separately': 16_100,
    'Head of Household': 24_150,
  },
  brackets: {
    Single: [
      { upTo: 12_400, rate: 10 },
      { upTo: 50_400, rate: 12 },
      { upTo: 105_700, rate: 22 },
      { upTo: 201_775, rate: 24 },
      { upTo: 256_225, rate: 32 },
      { upTo: 640_600, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Married Filing Jointly': [
      { upTo: 24_800, rate: 10 },
      { upTo: 100_800, rate: 12 },
      { upTo: 211_400, rate: 22 },
      { upTo: 403_550, rate: 24 },
      { upTo: 512_450, rate: 32 },
      { upTo: 768_700, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Married Filing Separately': [
      { upTo: 12_400, rate: 10 },
      { upTo: 50_400, rate: 12 },
      { upTo: 105_700, rate: 22 },
      { upTo: 201_775, rate: 24 },
      { upTo: 256_225, rate: 32 },
      { upTo: 384_350, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Head of Household': [
      { upTo: 17_700, rate: 10 },
      { upTo: 67_450, rate: 12 },
      { upTo: 105_700, rate: 22 },
      { upTo: 201_750, rate: 24 },
      { upTo: 256_200, rate: 32 },
      { upTo: 640_600, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
  },
};

/**
 * Tax year 2027 — IRS Rev. Proc. 2026-35 (section 4.01 & 4.15).
 */
const TABLE_2027: FederalTaxTable = {
  year: 2027,
  source: 'IRS Rev. Proc. 2026-35',
  standardDeduction: {
    Single: 16_600,
    'Married Filing Jointly': 33_200,
    'Married Filing Separately': 16_600,
    'Head of Household': 24_925,
  },
  brackets: {
    Single: [
      { upTo: 12_800, rate: 10 },
      { upTo: 52_025, rate: 12 },
      { upTo: 109_125, rate: 22 },
      { upTo: 208_325, rate: 24 },
      { upTo: 264_550, rate: 32 },
      { upTo: 661_375, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Married Filing Jointly': [
      { upTo: 25_600, rate: 10 },
      { upTo: 104_050, rate: 12 },
      { upTo: 218_250, rate: 22 },
      { upTo: 416_650, rate: 24 },
      { upTo: 529_100, rate: 32 },
      { upTo: 793_650, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Married Filing Separately': [
      { upTo: 12_800, rate: 10 },
      { upTo: 52_025, rate: 12 },
      { upTo: 109_125, rate: 22 },
      { upTo: 208_325, rate: 24 },
      { upTo: 264_550, rate: 32 },
      { upTo: 396_825, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
    'Head of Household': [
      { upTo: 18_250, rate: 10 },
      { upTo: 69_650, rate: 12 },
      { upTo: 109_100, rate: 22 },
      { upTo: 208_300, rate: 24 },
      { upTo: 264_550, rate: 32 },
      { upTo: 661_350, rate: 35 },
      { upTo: Number.POSITIVE_INFINITY, rate: 37 },
    ],
  },
};

export const FEDERAL_TAX_TABLES: Record<number, FederalTaxTable> = {
  2026: TABLE_2026,
  2027: TABLE_2027,
};

export const SUPPORTED_TAX_YEARS: number[] = Object.keys(FEDERAL_TAX_TABLES)
  .map(Number)
  .sort((a, b) => a - b);

export const TAX_TABLE_NOTE =
  'Federal income tax estimate only. Excludes FICA, state, local, NIIT, AMT, and credits.';

/**
 * Resolve the table for `requestedYear` (defaults to current calendar year).
 * Falls back to the closest supported year when `requestedYear` is out of range.
 */
export function getFederalTaxTable(requestedYear?: number): FederalTaxTable {
  const year = requestedYear ?? new Date().getFullYear();
  if (FEDERAL_TAX_TABLES[year]) return FEDERAL_TAX_TABLES[year];
  const minYear = SUPPORTED_TAX_YEARS[0];
  const maxYear = SUPPORTED_TAX_YEARS[SUPPORTED_TAX_YEARS.length - 1];
  if (year < minYear) return FEDERAL_TAX_TABLES[minYear];
  return FEDERAL_TAX_TABLES[maxYear];
}

export const TAX_TABLE_YEAR = getFederalTaxTable().year;

export function normalizeFilingStatus(raw: string | null | undefined): FilingStatus {
  const status = (raw || 'Single').toLowerCase();
  if (status.includes('joint') || status === 'married') return 'Married Filing Jointly';
  if (status.includes('separate')) return 'Married Filing Separately';
  if (status.includes('head')) return 'Head of Household';
  return 'Single';
}

export function standardDeductionFor(status: FilingStatus, taxYear?: number): number {
  return getFederalTaxTable(taxYear).standardDeduction[status];
}

export function estimateTaxableIncome({
  annualGross,
  annualBonus = 0,
  annualPreTaxDeductions = 0,
  filingStatus,
  taxYear,
}: {
  annualGross: number;
  annualBonus?: number;
  annualPreTaxDeductions?: number;
  filingStatus: string | null | undefined;
  taxYear?: number;
}): number {
  const status = normalizeFilingStatus(filingStatus);
  return Math.max(
    0,
    toNumber(annualGross) +
      toNumber(annualBonus) -
      toNumber(annualPreTaxDeductions) -
      standardDeductionFor(status, taxYear)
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
  taxYear,
}: {
  annualGross: number;
  annualBonus?: number;
  annualPreTaxDeductions?: number;
  filingStatus: string | null | undefined;
  taxYear?: number;
}): number {
  const taxableIncome = estimateTaxableIncome({
    annualGross,
    annualBonus,
    annualPreTaxDeductions,
    filingStatus,
    taxYear,
  });
  const status = normalizeFilingStatus(filingStatus);
  const brackets = getFederalTaxTable(taxYear).brackets[status];

  for (const bracket of brackets) {
    if (taxableIncome <= bracket.upTo) return bracket.rate;
  }

  return 37;
}

/** Progressive federal income tax liability on taxable income (not AGI). */
export function estimateFederalIncomeTax(
  taxableIncome: number,
  filingStatus: string | null | undefined,
  taxYear?: number
): number {
  const income = Math.max(0, toNumber(taxableIncome));
  if (income <= 0) return 0;

  const brackets = getFederalTaxTable(taxYear).brackets[normalizeFilingStatus(filingStatus)];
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
