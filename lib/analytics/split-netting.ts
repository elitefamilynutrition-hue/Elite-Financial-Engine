/**
 * Partial reimbursements and person-pool splits.
 * Keeps the original bill in its category and subtracts only the money that came back.
 */

import { resolveSpendCategory, personRules, categoryMatchesRule, type ClassificationRule, type ReimbursementAllocation } from '@/lib/analytics/classification';
import { merchantNetKey } from '@/lib/analytics/merchants';

export interface SplitTx {
  id?: string;
  amount: number | string | null;
  date?: string | null;
  name?: string | null;
  merchant_name?: string | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
  user_category_override?: string | null;
  category?: string | null;
  reimbursement_tx_id?: string | null;
  reimbursed_amount?: number | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function allocationMaps(allocations: ReimbursementAllocation[]): {
  byOutflow: Map<string, number>;
  byInflow: Map<string, number>;
} {
  const byOutflow = new Map<string, number>();
  const byInflow = new Map<string, number>();
  for (const row of allocations) {
    const amt = Number(row.amount || 0);
    if (!(amt > 0)) continue;
    byOutflow.set(row.outflow_tx_id, (byOutflow.get(row.outflow_tx_id) || 0) + amt);
    byInflow.set(row.inflow_tx_id, (byInflow.get(row.inflow_tx_id) || 0) + amt);
  }
  return { byOutflow, byInflow };
}

/**
 * Remaining credit pool after explicit allocations, plus leftover inflow cash
 * keyed by canonical person/merchant.
 */
export function remainingCreditPools(
  transactions: SplitTx[],
  allocations: ReimbursementAllocation[]
): { byId: Map<string, number>; byKey: Map<string, number> } {
  const { byInflow } = allocationMaps(allocations);
  const byId = new Map<string, number>();
  const byKey = new Map<string, number>();

  for (const tx of transactions) {
    const amt = Number(tx.amount || 0);
    if (amt >= 0) continue;
    const abs = Math.abs(amt);
    const used = tx.id ? byInflow.get(tx.id) || 0 : 0;
    const leftover = Math.max(0, abs - used);
    if (tx.id) byId.set(tx.id, leftover);
    const key = merchantNetKey(tx.name, tx.merchant_name);
    byKey.set(key, (byKey.get(key) || 0) + leftover);
  }

  return { byId, byKey };
}

export function applyExplicitReimbursement(
  tx: SplitTx,
  remainingOutflow: number,
  creditById: Map<string, number>
): { net: number; applied: number } {
  let net = remainingOutflow;
  let applied = 0;

  const annotated = Number(tx.reimbursed_amount || 0);
  if (annotated > 0) {
    const take = Math.min(net, annotated);
    net -= take;
    applied += take;
  }

  if (tx.reimbursement_tx_id) {
    const linked = creditById.get(tx.reimbursement_tx_id) || 0;
    if (linked > 0) {
      const take = Math.min(net, linked);
      net -= take;
      applied += take;
      creditById.set(tx.reimbursement_tx_id, linked - take);
    }
  }

  return { net: round2(net), applied: round2(applied) };
}

export function applyPersonPool(
  tx: SplitTx,
  remainingOutflow: number,
  rules: ClassificationRule[],
  creditByKey: Map<string, number>
): { net: number; applied: number } {
  const category = resolveSpendCategory(tx);
  let net = remainingOutflow;
  let applied = 0;

  for (const rule of personRules(rules)) {
    if (net <= 0.009) break;
    if (!categoryMatchesRule(category, rule.applies_to_categories || [])) continue;
    const available = creditByKey.get(rule.match_key) || 0;
    if (available <= 0) continue;
    const take = Math.min(net, available);
    net -= take;
    applied += take;
    creditByKey.set(rule.match_key, available - take);
  }

  return { net: round2(net), applied: round2(applied) };
}
