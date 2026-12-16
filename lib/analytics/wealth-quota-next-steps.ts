/**
 * When the 20% Wealth Quota exceeds IRS employee deferral (+ HSA) room,
 * coach the next vehicle and when the 401(k) fills at current paycheck pace.
 */

import type { WealthQuotaResult } from '@/lib/analytics/wealth-quota';
import {
  computeContributionRoom,
  type ContributionRoomResult,
} from '@/lib/tax/contribution-limits';

export type NextVehicle =
  | 'employee_401k'
  | 'hsa'
  | 'mega_backdoor'
  | 'backdoor_roth'
  | 'taxable_brokerage';

export interface WealthQuotaNextStepsInput {
  quota: WealthQuotaResult;
  age: number | null | undefined;
  ytdEmployeeDeferrals?: number | string | null;
  ytdHsa?: number | string | null;
  periodEmployeeDeferral?: number | string | null;
  periodHsa?: number | string | null;
  healthPlanType?: string | null;
  dependentsCount?: number | null;
  megaBackdoorEligible?: boolean | null;
  traditionalIraBalance?: number | string | null;
  asOf?: Date;
}

export interface WealthQuotaNextStepsResult {
  limits: ContributionRoomResult;
  /** Portion of 20% target that can sit in employee 401k + HSA ceilings (not match). */
  maxable_tax_advantaged: number;
  /** 20% target minus maxable shelters (match still credits quota separately). */
  overflow_to_taxable_path: number;
  quota_exceeds_401k_cap: boolean;
  employee_401k_cap: number;
  projected_401k_max_date: string | null;
  next_vehicle: NextVehicle;
  next_vehicle_label: string;
  headline: string;
  body: string;
  monthly_redirect_after_max: number;
}

function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatMoney(value: number): string {
  return `$${Math.round(value).toLocaleString('en-US')}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return 'later this year';
  const d = new Date(`${iso}T12:00:00`);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function pickNextVehicle(input: {
  limits: ContributionRoomResult;
  megaBackdoor: boolean;
  tradIra: number;
  overflow: number;
}): { vehicle: NextVehicle; label: string } {
  const { limits, megaBackdoor, tradIra, overflow } = input;
  if (limits.employee_401k.remaining > 1) {
    return { vehicle: 'employee_401k', label: 'employee 401(k) / Roth deferrals' };
  }
  if (limits.hsa && limits.hsa.remaining > 1) {
    return { vehicle: 'hsa', label: 'HSA' };
  }
  if (megaBackdoor) {
    return { vehicle: 'mega_backdoor', label: 'mega backdoor Roth (after-tax 401k → Roth)' };
  }
  if (tradIra <= 0 && overflow > 0) {
    return { vehicle: 'backdoor_roth', label: 'backdoor Roth IRA' };
  }
  return { vehicle: 'taxable_brokerage', label: 'taxable brokerage' };
}

export function computeWealthQuotaNextSteps(
  input: WealthQuotaNextStepsInput
): WealthQuotaNextStepsResult {
  const asOf = input.asOf ?? new Date();
  const periods = Math.max(1, input.quota.periods_per_year || 24);

  const ytdEmployee =
    num(input.ytdEmployeeDeferrals) ||
    // Prefer employee-only credited when YTD mode; else estimate from period × elapsed not available → 0
    (input.quota.credited_source === 'institution_ytd' ||
    input.quota.credited_source === 'paystub_ytd'
      ? input.quota.employee_credited_annual
      : 0);

  const ytdHsa =
    num(input.ytdHsa) ||
    (input.quota.credited_source === 'institution_ytd' ||
    input.quota.credited_source === 'paystub_ytd'
      ? input.quota.hsa_credited_annual
      : 0);

  const periodEmployee =
    num(input.periodEmployeeDeferral) ||
    (periods > 0 ? input.quota.employee_credited_annual / periods : 0);

  const periodHsa =
    num(input.periodHsa) || (periods > 0 ? input.quota.hsa_credited_annual / periods : 0);

  const limits = computeContributionRoom({
    age: input.age,
    ytdEmployeeDeferrals: ytdEmployee,
    ytdHsa,
    periodEmployeeDeferral: periodEmployee,
    periodHsa,
    healthPlanType: input.healthPlanType,
    dependentsCount: input.dependentsCount,
    asOf,
    periodsPerYear: periods,
  });

  const hsaRoom = limits.hsa?.limit ?? 0;
  const maxable = round2(limits.employee_401k.limit + hsaRoom);
  const target = input.quota.target_annual;
  const overflow = round2(Math.max(0, target - maxable));
  const quotaExceeds = target > limits.employee_401k.limit + 0.5;

  const tradIra = num(input.traditionalIraBalance);
  const picked = pickNextVehicle({
    limits,
    megaBackdoor: Boolean(input.megaBackdoorEligible),
    tradIra,
    overflow,
  });

  const monthsLeft = Math.max(1, input.quota.months_remaining_in_year || 1);
  const monthlyRedirect = round2(overflow / monthsLeft);

  let headline: string;
  let body: string;

  if (target <= 0) {
    headline = 'Set gross pay to unlock quota coaching';
    body = 'Wealth Quota needs a paystub or annual salary before contribution ceilings apply.';
  } else if (!quotaExceeds && overflow <= 0) {
    headline = '20% fits inside IRS tax-advantaged room';
    body = `Your ${formatMoney(target)} quota is at or below employee 401(k)${
      hsaRoom > 0 ? ` + HSA (${formatMoney(hsaRoom)})` : ''
    } ceilings for ${limits.tax_year}. Employer match still credits the quota but does not use deferral room.`;
  } else if (limits.employee_401k.remaining > 1 && limits.employee_401k.projected_max_date) {
    headline = `Projecting 401(k) max around ${formatDate(limits.employee_401k.projected_max_date)}`;
    body = `IRS employee deferral cap is ${formatMoney(limits.employee_401k.limit)} (${limits.tax_year})${
      overflow > 0 ? ` — below your ${formatMoney(target)} wealth quota` : ''
    }. At ~${formatMoney(periodEmployee)}/paycheck, you fill the cap around ${formatDate(
      limits.employee_401k.projected_max_date
    )}. After that, redirect ~${formatMoney(monthlyRedirect)}/mo to ${picked.label} to stay on the 20% path.`;
  } else if (limits.employee_401k.remaining <= 1) {
    headline = 'Employee 401(k) deferral room is full';
    body = `You've hit (or are at) the ${formatMoney(limits.employee_401k.limit)} employee deferral ceiling. Next: ${
      picked.label
    }${
      overflow > 0 ? ` — about ${formatMoney(monthlyRedirect)}/mo covers the rest of the 20% quota` : ''
    }.${
      tradIra > 0 && picked.vehicle === 'backdoor_roth'
        ? ''
        : tradIra > 0 && picked.vehicle === 'taxable_brokerage'
          ? ` Traditional IRA balance (${formatMoney(tradIra)}) complicates backdoor Roth — consider reverse rollover first.`
          : ''
    }`;
  } else {
    headline = 'Quota above employee 401(k) ceiling';
    body = `20% target ${formatMoney(target)} exceeds the ${formatMoney(
      limits.employee_401k.limit
    )} employee deferral max. Max the 401(k), then use ${picked.label} for ~${formatMoney(
      monthlyRedirect
    )}/mo of overflow. Employer match counts toward the quota without consuming deferral room.`;
  }

  if (tradIra > 0 && picked.vehicle === 'backdoor_roth') {
    // Shouldn't happen due to pickNextVehicle — keep note if logic changes
    body += ` Pro-rata caution: Traditional IRA ${formatMoney(tradIra)} may tax a backdoor Roth.`;
  }

  return {
    limits,
    maxable_tax_advantaged: maxable,
    overflow_to_taxable_path: overflow,
    quota_exceeds_401k_cap: quotaExceeds,
    employee_401k_cap: limits.employee_401k.limit,
    projected_401k_max_date: limits.employee_401k.projected_max_date,
    next_vehicle: picked.vehicle,
    next_vehicle_label: picked.label,
    headline,
    body,
    monthly_redirect_after_max: monthlyRedirect,
  };
}
