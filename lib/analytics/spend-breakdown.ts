/**
 * Top-merchant breakdowns for Survival Floor and Category Burn education UI.
 */

import { isWithinWindow, countsTowardCategoryBurn, resolveIntent } from '@/lib/analytics/intent';
import { merchantDisplayName, merchantNetKey } from '@/lib/analytics/merchants';
import {
  netSurvivalSpend,
  SURVIVAL_NET_WINDOW_DAYS,
  type NamedSinkingFund,
  type NettableTx,
} from '@/lib/analytics/survival-netting';
import type { ClassificationRule, ReimbursementAllocation } from '@/lib/analytics/classification';
import {
  applyExplicitReimbursement,
  applyPersonPool,
  remainingCreditPools,
} from '@/lib/analytics/split-netting';

export interface SpendContributor {
  merchant_key: string;
  display_name: string;
  amount: number;
  monthly_amount?: number;
  pct: number;
  count: number;
  intent: 'survival' | 'creep' | 'offense' | 'transfer';
}

interface TxLike {
  amount: number | string | null;
  date?: string | null;
  name?: string | null;
  merchant_name?: string | null;
  category?: string | null;
  user_category_override?: string | null;
  transaction_intent?: string | null;
  is_internal_transfer?: boolean | null;
  user_intent_override?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  pending?: boolean | null;
  id?: string;
  reimbursement_tx_id?: string | null;
  reimbursed_amount?: number | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function topFromMap(
  groups: Map<string, { name: string; amount: number; count: number; intent: SpendContributor['intent'] }>,
  total: number,
  limit: number
): SpendContributor[] {
  return [...groups.entries()]
    .map(([merchant_key, g]) => ({
      merchant_key,
      display_name: g.name,
      amount: round2(g.amount),
      pct: total > 0 ? round2((g.amount / total) * 100) : 0,
      count: g.count,
      intent: g.intent,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
}

/** Merchants feeding Survival Floor after credit netting + insurance-pad suppression. */
export function summarizeSurvivalContributors(
  transactions: TxLike[],
  opts?: {
    now?: Date;
    limit?: number;
    windowDays?: number;
    sinkingFunds?: NamedSinkingFund[];
    rules?: ClassificationRule[];
    reimbursements?: ReimbursementAllocation[];
  }
): { total: number; contributors: SpendContributor[] } {
  const limit = opts?.limit ?? 8;
  const netted = netSurvivalSpend(transactions as NettableTx[], opts?.sinkingFunds || [], {
    now: opts?.now,
    windowDays: opts?.windowDays ?? SURVIVAL_NET_WINDOW_DAYS,
    rules: opts?.rules,
    reimbursements: opts?.reimbursements,
  });
  const monthlyFactor = netted.covered_days > 0 ? netted.covered_days / 30 : 1;

  const contributors: SpendContributor[] = netted.merchant_nets.slice(0, limit).map((m) => ({
    merchant_key: m.merchant_key,
    display_name: m.display_name,
    amount: m.amount,
    monthly_amount: round2(m.amount / monthlyFactor),
    pct: netted.survival_spend > 0 ? round2((m.amount / netted.survival_spend) * 100) : 0,
    count: m.count,
    intent: 'survival' as const,
  }));

  return { total: netted.survival_spend, contributors };
}

/** Merchants feeding Category Burn (survival + creep, trailing window). */
export function summarizeBurnContributors(
  transactions: TxLike[],
  opts?: {
    now?: Date;
    limit?: number;
    windowDays?: number;
    rules?: ClassificationRule[];
    reimbursements?: ReimbursementAllocation[];
  }
): {
  total: number;
  survival_total: number;
  creep_total: number;
  contributors: SpendContributor[];
} {
  const now = opts?.now ?? new Date();
  const windowDays = opts?.windowDays ?? 30;
  const limit = opts?.limit ?? 8;
  const windowStart = new Date(now);
  windowStart.setDate(windowStart.getDate() - windowDays);

  const groups = new Map<
    string,
    { name: string; amount: number; count: number; intent: SpendContributor['intent'] }
  >();
  let total = 0;
  let survivalTotal = 0;
  let creepTotal = 0;

  const inWindow = transactions.filter((tx) => isWithinWindow(tx.date, windowStart));
  const leftover = remainingCreditPools(inWindow, opts?.reimbursements || []);
  const creditById = leftover.byId;
  const creditByKey = leftover.byKey;
  const rules = opts?.rules || [];

  for (const tx of inWindow) {
    if (!countsTowardCategoryBurn(tx)) continue;
    let amt = Number(tx.amount || 0);
    if (amt <= 0) continue;
    const explicit = applyExplicitReimbursement(tx, amt, creditById);
    amt = explicit.net;
    const key = merchantNetKey(tx.name, tx.merchant_name);
    const available = creditByKey.get(key) || 0;
    if (amt > 0.009 && available > 0) {
      const applied = Math.min(amt, available);
      amt -= applied;
      creditByKey.set(key, available - applied);
    }
    amt = applyPersonPool(tx, amt, rules, creditByKey).net;
    if (amt <= 0.009) continue;
    const intent = resolveIntent(tx);
    total += amt;
    if (intent === 'creep') creepTotal += amt;
    else survivalTotal += amt;

    const g = groups.get(key) || {
      name: merchantDisplayName(tx.name, tx.merchant_name),
      amount: 0,
      count: 0,
      intent: intent === 'creep' ? 'creep' : 'survival',
    };
    g.amount += amt;
    g.count += 1;
    if (intent === 'creep') g.intent = 'creep';
    groups.set(key, g);
  }

  return {
    total: round2(total),
    survival_total: round2(survivalTotal),
    creep_total: round2(creepTotal),
    contributors: topFromMap(groups, total, limit),
  };
}
