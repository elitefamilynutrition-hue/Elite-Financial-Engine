/**
 * IRS retirement / HSA contribution ceilings for Wealth Quota coaching —
 * keyed by tax year so future-year COLA releases can be added without
 * overwriting current-year caps before Jan 1.
 *
 * Employer match does NOT count against the employee elective deferral (402(g)).
 */

export interface ContributionLimitsTable {
  year: number;
  source: string;
  employee_401k_deferral: number;
  employee_401k_catchup_50: number;
  /** SECURE 2.0 higher catch-up for ages 60–63 in the calendar year. */
  employee_401k_catchup_60_63: number;
  ira: number;
  ira_catchup_50: number;
  hsa_self: number;
  hsa_family: number;
  hsa_catchup_55: number;
}

export const LIMITS_2026: ContributionLimitsTable = {
  year: 2026,
  source: 'IRS Notice 2025-67 / Rev. Proc. 2025-19',
  employee_401k_deferral: 24_500,
  employee_401k_catchup_50: 8_000,
  employee_401k_catchup_60_63: 11_250,
  ira: 7_500,
  ira_catchup_50: 1_100,
  hsa_self: 4_400,
  hsa_family: 8_750,
  hsa_catchup_55: 1_000,
};

export const LIMITS_2027: ContributionLimitsTable = {
  year: 2027,
  source: 'IRS Notice 2026-66 / Rev. Proc. 2026-24',
  employee_401k_deferral: 25_500,
  employee_401k_catchup_50: 8_500,
  employee_401k_catchup_60_63: 11_750,
  ira: 7_500,
  ira_catchup_50: 1_100,
  hsa_self: 4_500,
  hsa_family: 9_000,
  hsa_catchup_55: 1_000,
};

export const CONTRIBUTION_LIMITS_BY_YEAR: Record<number, ContributionLimitsTable> = {
  2026: LIMITS_2026,
  2027: LIMITS_2027,
};

export const SUPPORTED_LIMIT_YEARS: number[] = Object.keys(CONTRIBUTION_LIMITS_BY_YEAR)
  .map(Number)
  .sort((a, b) => a - b);

export function getContributionLimitsTable(requestedYear?: number): ContributionLimitsTable {
  const year = requestedYear ?? new Date().getFullYear();
  if (CONTRIBUTION_LIMITS_BY_YEAR[year]) return CONTRIBUTION_LIMITS_BY_YEAR[year];
  const minYear = SUPPORTED_LIMIT_YEARS[0];
  const maxYear = SUPPORTED_LIMIT_YEARS[SUPPORTED_LIMIT_YEARS.length - 1];
  if (year < minYear) return CONTRIBUTION_LIMITS_BY_YEAR[minYear];
  return CONTRIBUTION_LIMITS_BY_YEAR[maxYear];
}

export const CONTRIBUTION_LIMITS_YEAR = getContributionLimitsTable().year;

export type HsaCoverage = 'none' | 'self' | 'family';

export interface ContributionLimitsInput {
  age: number | null | undefined;
  ytdEmployeeDeferrals?: number | string | null;
  ytdHsa?: number | string | null;
  /** Per-paycheck employee 401k+Roth (period amount, not annualized). */
  periodEmployeeDeferral?: number | string | null;
  /** Per-paycheck HSA contribution. */
  periodHsa?: number | string | null;
  healthPlanType?: string | null;
  /** Dependents > 0 → family HSA ceiling when HDHP. */
  dependentsCount?: number | null;
  asOf?: Date;
  periodsPerYear?: number;
  taxYear?: number;
}

export interface VehicleRoom {
  limit: number;
  ytd: number;
  remaining: number;
  /** ISO date when current period pace fills the limit, or null if already maxed / no pace. */
  projected_max_date: string | null;
  periods_until_max: number | null;
}

export interface ContributionRoomResult {
  tax_year: number;
  employee_401k: VehicleRoom;
  hsa: VehicleRoom | null;
  ira: VehicleRoom;
  /** True when health plan looks HDHP / HSA-eligible. */
  hsa_eligible: boolean;
  hsa_coverage: HsaCoverage;
  note: string;
}

function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isHsaEligiblePlan(healthPlanType: string | null | undefined): boolean {
  const raw = (healthPlanType || '').toLowerCase();
  return raw.includes('hdhp') || raw.includes('hsa');
}

export function resolveHsaCoverage(
  healthPlanType: string | null | undefined,
  dependentsCount: number | null | undefined
): HsaCoverage {
  if (!isHsaEligiblePlan(healthPlanType)) return 'none';
  return num(dependentsCount) > 0 ? 'family' : 'self';
}

/** Employee elective deferral ceiling including age-based catch-up (402(g) + 414(v)). */
export function employee401kLimit(
  age: number | null | undefined,
  taxYear?: number
): number {
  const table = getContributionLimitsTable(taxYear);
  const a = num(age);
  let limit = table.employee_401k_deferral;
  if (a >= 60 && a <= 63) {
    limit += table.employee_401k_catchup_60_63;
  } else if (a >= 50) {
    limit += table.employee_401k_catchup_50;
  }
  return limit;
}

export function hsaLimit(
  coverage: HsaCoverage,
  age: number | null | undefined,
  taxYear?: number
): number {
  if (coverage === 'none') return 0;
  const table = getContributionLimitsTable(taxYear);
  let limit = coverage === 'family' ? table.hsa_family : table.hsa_self;
  if (num(age) >= 55) limit += table.hsa_catchup_55;
  return limit;
}

export function iraLimit(age: number | null | undefined, taxYear?: number): number {
  const table = getContributionLimitsTable(taxYear);
  let limit = table.ira;
  if (num(age) >= 50) limit += table.ira_catchup_50;
  return limit;
}

function projectMaxDate(
  ytd: number,
  limit: number,
  periodAmount: number,
  asOf: Date,
  periodsPerYear: number
): { date: string | null; periodsUntil: number | null } {
  if (limit <= 0) return { date: null, periodsUntil: null };
  if (ytd >= limit) return { date: null, periodsUntil: 0 };
  if (periodAmount <= 0 || periodsPerYear <= 0) {
    return { date: null, periodsUntil: null };
  }
  const remaining = limit - ytd;
  const periodsUntil = Math.ceil(remaining / periodAmount);
  const daysPerPeriod = 365 / periodsPerYear;
  const fill = new Date(asOf.getTime());
  fill.setDate(fill.getDate() + Math.round(periodsUntil * daysPerPeriod));
  const yearEnd = new Date(asOf.getFullYear(), 11, 31);
  const capped = fill > yearEnd ? yearEnd : fill;
  return {
    date: capped.toISOString().slice(0, 10),
    periodsUntil,
  };
}

function vehicleRoom(
  limit: number,
  ytd: number,
  periodAmount: number,
  asOf: Date,
  periodsPerYear: number
): VehicleRoom {
  const remaining = Math.max(0, round2(limit - ytd));
  const projected = projectMaxDate(ytd, limit, periodAmount, asOf, periodsPerYear);
  return {
    limit: round2(limit),
    ytd: round2(ytd),
    remaining,
    projected_max_date: projected.date,
    periods_until_max: projected.periodsUntil,
  };
}

/**
 * Remaining IRS room by vehicle. Employer match is intentionally ignored for 401(k) room.
 */
export function computeContributionRoom(input: ContributionLimitsInput): ContributionRoomResult {
  const asOf = input.asOf ?? new Date();
  const table = getContributionLimitsTable(input.taxYear ?? asOf.getFullYear());
  const periods = Math.max(1, num(input.periodsPerYear) || 24);
  const coverage = resolveHsaCoverage(input.healthPlanType, input.dependentsCount);
  const hsaEligible = coverage !== 'none';

  const employeeLimit = employee401kLimit(input.age, table.year);
  const employeeYtd = num(input.ytdEmployeeDeferrals);
  const periodEmployee = num(input.periodEmployeeDeferral);

  const hsaCeiling = hsaLimit(coverage, input.age, table.year);
  const hsaYtd = num(input.ytdHsa);
  const periodHsa = num(input.periodHsa);

  const iraCeiling = iraLimit(input.age, table.year);

  return {
    tax_year: table.year,
    employee_401k: vehicleRoom(employeeLimit, employeeYtd, periodEmployee, asOf, periods),
    hsa: hsaEligible
      ? vehicleRoom(hsaCeiling, hsaYtd, periodHsa, asOf, periods)
      : null,
    ira: vehicleRoom(iraCeiling, 0, 0, asOf, periods),
    hsa_eligible: hsaEligible,
    hsa_coverage: coverage,
    note:
      'Employer match does not count against the employee 401(k) elective deferral limit (IRC 402(g)). Educational estimate only.',
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
