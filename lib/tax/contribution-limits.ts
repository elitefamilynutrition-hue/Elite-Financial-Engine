/**
 * IRS retirement / HSA contribution ceilings for Wealth Quota coaching.
 * Employer match does NOT count against the employee elective deferral (402(g)).
 *
 * Source year: 2026 (IRS Notice 2025-67 / Rev. Proc. 2025-19).
 */

export const CONTRIBUTION_LIMITS_YEAR = 2026;

export const LIMITS_2026 = {
  employee_401k_deferral: 24_500,
  employee_401k_catchup_50: 8_000,
  /** SECURE 2.0 higher catch-up for ages 60–63 in the calendar year. */
  employee_401k_catchup_60_63: 11_250,
  ira: 7_500,
  ira_catchup_50: 1_100,
  hsa_self: 4_400,
  hsa_family: 8_750,
  hsa_catchup_55: 1_000,
} as const;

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
export function employee401kLimit(age: number | null | undefined): number {
  const a = num(age);
  let limit = LIMITS_2026.employee_401k_deferral;
  if (a >= 60 && a <= 63) {
    limit += LIMITS_2026.employee_401k_catchup_60_63;
  } else if (a >= 50) {
    limit += LIMITS_2026.employee_401k_catchup_50;
  }
  return limit;
}

export function hsaLimit(
  coverage: HsaCoverage,
  age: number | null | undefined
): number {
  if (coverage === 'none') return 0;
  let limit = coverage === 'family' ? LIMITS_2026.hsa_family : LIMITS_2026.hsa_self;
  if (num(age) >= 55) limit += LIMITS_2026.hsa_catchup_55;
  return limit;
}

export function iraLimit(age: number | null | undefined): number {
  let limit = LIMITS_2026.ira;
  if (num(age) >= 50) limit += LIMITS_2026.ira_catchup_50;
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
  // Cap to Dec 31 of tax year if projection spills past year-end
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
  const periods = Math.max(1, num(input.periodsPerYear) || 24);
  const coverage = resolveHsaCoverage(input.healthPlanType, input.dependentsCount);
  const hsaEligible = coverage !== 'none';

  const employeeLimit = employee401kLimit(input.age);
  const employeeYtd = num(input.ytdEmployeeDeferrals);
  const periodEmployee = num(input.periodEmployeeDeferral);

  const hsaCeiling = hsaLimit(coverage, input.age);
  const hsaYtd = num(input.ytdHsa);
  const periodHsa = num(input.periodHsa);

  const iraCeiling = iraLimit(input.age);

  return {
    tax_year: CONTRIBUTION_LIMITS_YEAR,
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
