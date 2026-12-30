import {
  netSurvivalSpend,
  type CorrelationDismissal,
  type NamedSinkingFund,
  type NettableTx,
  type SurvivalCorrelationGroup,
  type SurvivalCorrelationProposal,
} from '@/lib/analytics/survival-netting';
import type { ClassificationRule, ReimbursementAllocation } from '@/lib/analytics/classification';

/**
 * The Survival Floor: how much cash the user needs to survive `targetMonths`
 * with no income.
 *
 * Counts only the survival bucket (baseline living costs). Creep is excluded
 * on purpose — it is a deviation warning, not part of the emergency floor.
 * Credits / reimbursements are netted; insurance txs are suppressed when an
 * insurance-like sinking pad already covers that obligation.
 */

export const SURVIVAL_WINDOW_DAYS = 90;
export const DEFAULT_TARGET_MONTHS = 6;

export interface SinkingFund extends NamedSinkingFund {
  target_amount: number | string | null;
  recurring_schedule: string | null;
}

export interface SurvivalFloorResult {
  window_days: number;
  survival_spend: number;
  base_monthly_burn: number;
  monthly_sinking_pad: number;
  monthly_burn_rate: number;
  target_months: number;
  survival_floor: number;
  gross_survival_spend: number;
  credit_netted: number;
  insurance_suppressed: number;
  insurance_pad_active: boolean;
  proposals: SurvivalCorrelationProposal[];
  correlation_groups: SurvivalCorrelationGroup[];
  merchant_nets: {
    merchant_key: string;
    display_name: string;
    amount: number;
    count: number;
  }[];
}

const SCHEDULE_DIVISOR: Record<string, number> = {
  Annual: 12,
  'Semi-Annual': 6,
  Quarterly: 3,
  Monthly: 1,
};

/**
 * Non-monthly obligations (registrations, insurance premiums) divided into a
 * monthly accrual so the emergency floor covers them too.
 */
export function monthlySinkingPad(funds: SinkingFund[]): number {
  return funds.reduce((total, fund) => {
    const amount = Number(fund.target_amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) return total;
    const divisor = SCHEDULE_DIVISOR[fund.recurring_schedule || 'Annual'] ?? 12;
    return total + amount / divisor;
  }, 0);
}

export function computeSurvivalFloor({
  transactions,
  sinkingFunds,
  targetMonths = DEFAULT_TARGET_MONTHS,
  now = new Date(),
  dismissals,
  rules,
  reimbursements,
}: {
  transactions: NettableTx[];
  sinkingFunds: SinkingFund[];
  targetMonths?: number | null;
  now?: Date;
  dismissals?: CorrelationDismissal[];
  rules?: ClassificationRule[];
  reimbursements?: ReimbursementAllocation[];
}): SurvivalFloorResult {
  const netted = netSurvivalSpend(transactions, sinkingFunds, {
    now,
    windowDays: SURVIVAL_WINDOW_DAYS,
    dismissals,
    rules,
    reimbursements,
  });

  const baseMonthlyBurn = netted.survival_spend / (netted.covered_days / 30);
  const pad = monthlySinkingPad(sinkingFunds);
  const monthlyBurnRate = baseMonthlyBurn + pad;

  const months = Number(targetMonths) > 0 ? Number(targetMonths) : DEFAULT_TARGET_MONTHS;

  return {
    window_days: netted.covered_days,
    survival_spend: round2(netted.survival_spend),
    base_monthly_burn: round2(baseMonthlyBurn),
    monthly_sinking_pad: round2(pad),
    monthly_burn_rate: round2(monthlyBurnRate),
    target_months: months,
    survival_floor: round2(monthlyBurnRate * months),
    gross_survival_spend: netted.gross_survival_spend,
    credit_netted: netted.credit_netted,
    insurance_suppressed: netted.insurance_suppressed,
    insurance_pad_active: netted.insurance_pad_active,
    proposals: netted.proposals,
    correlation_groups: netted.correlation_groups,
    merchant_nets: netted.merchant_nets,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
