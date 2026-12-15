/**
 * Top-merchant breakdowns for Survival Floor and Category Burn education UI.
 */

import { isSurvivalSpend, isWithinWindow, countsTowardCategoryBurn, resolveIntent } from '@/lib/analytics/intent';
import { merchantNetKey } from '@/lib/analytics/merchants';
import { SURVIVAL_WINDOW_DAYS } from '@/lib/analytics/survival-floor';

export interface SpendContributor {
  merchant_key: string;
  display_name: string;
  amount: number;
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

/** Merchants feeding Survival Floor (same window / filters as computeSurvivalFloor). */
export function summarizeSurvivalContributors(
  transactions: TxLike[],
  opts?: { now?: Date; limit?: number; windowDays?: number }
): { total: number; contributors: SpendContributor[] } {
  const now = opts?.now ?? new Date();
  const windowDays = opts?.windowDays ?? SURVIVAL_WINDOW_DAYS;
  const limit = opts?.limit ?? 8;
  const windowStart = new Date(now);
  windowStart.setDate(windowStart.getDate() - windowDays);

  const groups = new Map<
    string,
    { name: string; amount: number; count: number; intent: SpendContributor['intent'] }
  >();
  let total = 0;

  for (const tx of transactions) {
    if (!isWithinWindow(tx.date, windowStart)) continue;
    if (!isSurvivalSpend(tx)) continue;
    const amt = Number(tx.amount || 0);
    if (amt <= 0) continue;
    total += amt;
    const key = merchantNetKey(tx.name, tx.merchant_name);
    const g = groups.get(key) || {
      name: tx.merchant_name || tx.name || key,
      amount: 0,
      count: 0,
      intent: 'survival' as const,
    };
    g.amount += amt;
    g.count += 1;
    groups.set(key, g);
  }

  return { total: round2(total), contributors: topFromMap(groups, total, limit) };
}

/** Merchants feeding Category Burn (survival + creep, trailing window). */
export function summarizeBurnContributors(
  transactions: TxLike[],
  opts?: { now?: Date; limit?: number; windowDays?: number }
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

  for (const tx of transactions) {
    if (!isWithinWindow(tx.date, windowStart)) continue;
    if (!countsTowardCategoryBurn(tx)) continue;
    const amt = Number(tx.amount || 0);
    if (amt <= 0) continue;
    const intent = resolveIntent(tx);
    total += amt;
    if (intent === 'creep') creepTotal += amt;
    else survivalTotal += amt;

    const key = merchantNetKey(tx.name, tx.merchant_name);
    const g = groups.get(key) || {
      name: tx.merchant_name || tx.name || key,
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
