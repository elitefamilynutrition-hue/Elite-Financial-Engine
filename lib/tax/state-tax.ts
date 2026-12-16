/**
 * Lightweight state income-tax estimates for tax break-even coaching.
 * Not a CPA engine — flat rates or coarse progressive slices only.
 * City/local tax is intentionally omitted.
 */

export type StateTaxResult =
  | { modeled: true; state: string; tax: number; method: string }
  | { modeled: false; state: string | null; tax: 0; reason: string };

const NO_INCOME_TAX = new Set([
  'AK',
  'FL',
  'NV',
  'NH', // wages only — treat as no wage tax for planning
  'SD',
  'TN',
  'TX',
  'WA',
  'WY',
]);

/** Flat (or near-flat) wage tax rates used for break-even estimates. */
const FLAT_RATES: Record<string, number> = {
  AZ: 0.025, // Arizona flat
  CO: 0.044,
  IL: 0.0495,
  IN: 0.03,
  KY: 0.04,
  MA: 0.05,
  MI: 0.0425,
  NC: 0.0425,
  PA: 0.0307,
  UT: 0.0455,
};

type ProgressiveBracket = { upTo: number; rate: number };

/** Coarse single-filer progressive tables (taxable income proxy = federal taxable). */
const PROGRESSIVE: Record<string, ProgressiveBracket[]> = {
  CA: [
    { upTo: 10_756, rate: 0.01 },
    { upTo: 25_499, rate: 0.02 },
    { upTo: 40_245, rate: 0.04 },
    { upTo: 55_866, rate: 0.06 },
    { upTo: 70_606, rate: 0.08 },
    { upTo: 360_788, rate: 0.093 },
    { upTo: 432_947, rate: 0.103 },
    { upTo: 721_574, rate: 0.113 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.123 },
  ],
  NY: [
    { upTo: 8_500, rate: 0.04 },
    { upTo: 11_700, rate: 0.045 },
    { upTo: 13_900, rate: 0.0525 },
    { upTo: 80_650, rate: 0.055 },
    { upTo: 215_400, rate: 0.06 },
    { upTo: 1_077_550, rate: 0.0685 },
    { upTo: 5_000_000, rate: 0.0965 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.103 },
  ],
  OR: [
    { upTo: 4_050, rate: 0.0475 },
    { upTo: 10_200, rate: 0.0675 },
    { upTo: 125_000, rate: 0.0875 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.099 },
  ],
};

function normalizeState(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).trim().toUpperCase().slice(0, 2);
  return /^[A-Z]{2}$/.test(s) ? s : null;
}

function progressiveTax(income: number, brackets: ProgressiveBracket[]): number {
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    const slice = Math.min(income, b.upTo) - prev;
    if (slice <= 0) break;
    tax += slice * b.rate;
    prev = b.upTo;
    if (income <= b.upTo) break;
  }
  return round2(tax);
}

/**
 * Estimate state income tax on a federal-taxable-income proxy.
 */
export function estimateStateIncomeTax(
  stateRaw: string | null | undefined,
  taxableIncomeProxy: number
): StateTaxResult {
  const state = normalizeState(stateRaw);
  const income = Math.max(0, Number(taxableIncomeProxy) || 0);

  if (!state) {
    return { modeled: false, state: null, tax: 0, reason: 'No state of residence on profile' };
  }

  if (NO_INCOME_TAX.has(state)) {
    return { modeled: true, state, tax: 0, method: 'no_wage_income_tax' };
  }

  if (FLAT_RATES[state] != null) {
    return {
      modeled: true,
      state,
      tax: round2(income * FLAT_RATES[state]),
      method: `flat_${(FLAT_RATES[state] * 100).toFixed(2)}pct`,
    };
  }

  if (PROGRESSIVE[state]) {
    return {
      modeled: true,
      state,
      tax: progressiveTax(income, PROGRESSIVE[state]),
      method: 'progressive_approx',
    };
  }

  return {
    modeled: false,
    state,
    tax: 0,
    reason: `State ${state} not modeled — federal-only break-even shown`,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
