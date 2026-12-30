/**
 * Learned merchant/person rules + account-aware annotation.
 * Applied at read time so Plaid sync never clobbers the user's labels.
 */

import {
  intentFromSpendCategory,
  merchantSpendHint,
  normalizeBucketId,
  resolveCategoryBucketId,
} from '@/lib/analytics/category-buckets';
import type { TransactionIntent } from '@/lib/analytics/intent';
import {
  isBareCardBrandPayoff,
  isLinkedCardPayoff,
  isP2PName,
  merchantDisplayName,
  merchantNetKey,
  type LinkedAccountHint,
} from '@/lib/analytics/merchants';

export type RuleMatchKind = 'merchant' | 'person';

export interface ClassificationRule {
  id?: string;
  match_key: string;
  match_kind: RuleMatchKind;
  spend_category?: string | null;
  intent?: TransactionIntent | null;
  applies_to_categories?: string[] | null;
}

export interface ReimbursementAllocation {
  outflow_tx_id: string;
  inflow_tx_id: string;
  amount: number;
}

export interface ClassificationState {
  rules: ClassificationRule[];
  reimbursements: ReimbursementAllocation[];
}

export interface AnnotatableTx {
  id?: string;
  amount?: number | string | null;
  name?: string | null;
  merchant_name?: string | null;
  category?: string | null;
  account_id?: string | null;
  user_spend_category?: string | null;
  user_category_override?: string | null;
  user_intent_override?: string | null;
  learned_spend_category?: string | null;
  learned_intent?: TransactionIntent | string | null;
  learned_rule_id?: string | null;
  learned_match_key?: string | null;
  linked_card_payoff?: boolean | null;
  canonical_merchant_key?: string | null;
  canonical_display_name?: string | null;
  reimbursed_amount?: number | null;
}

export function matchRuleForTx(
  tx: AnnotatableTx,
  rules: ClassificationRule[]
): ClassificationRule | null {
  const key = merchantNetKey(tx.name, tx.merchant_name);
  const person = isP2PName(tx.name, tx.merchant_name);
  const preferredKind: RuleMatchKind = person ? 'person' : 'merchant';
  return (
    rules.find((rule) => rule.match_kind === preferredKind && rule.match_key === key) ||
    rules.find((rule) => rule.match_key === key) ||
    null
  );
}

export function resolveSpendCategory(tx: AnnotatableTx): string {
  if (tx.user_spend_category) return tx.user_spend_category;
  if (tx.learned_spend_category) return tx.learned_spend_category;
  const hint = merchantSpendHint(tx.name, tx.merchant_name);
  if (hint) return hint;
  const raw = tx.user_category_override || tx.category;
  return resolveCategoryBucketId(raw);
}

export function annotateTransaction<T extends AnnotatableTx>(
  tx: T,
  state: ClassificationState,
  accounts: LinkedAccountHint[]
): T {
  const key = merchantNetKey(tx.name, tx.merchant_name);
  const rule = matchRuleForTx(tx, state.rules);
  const source = accounts.find((a) => a.plaid_account_id && a.plaid_account_id === tx.account_id);
  const linkedPayoff =
    Number(tx.amount || 0) > 0 &&
    (isLinkedCardPayoff(tx, accounts) ||
      isBareCardBrandPayoff(tx.name, tx.merchant_name, source?.account_type));

  const reimbursed = (state.reimbursements || [])
    .filter((row) => row.outflow_tx_id === tx.id)
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);

  return {
    ...tx,
    canonical_merchant_key: key,
    canonical_display_name: merchantDisplayName(tx.name, tx.merchant_name),
    learned_spend_category: rule?.spend_category || tx.learned_spend_category || null,
    learned_intent: rule?.intent || tx.learned_intent || null,
    learned_rule_id: rule?.id || tx.learned_rule_id || null,
    learned_match_key: rule?.match_key || key,
    linked_card_payoff: linkedPayoff,
    reimbursed_amount: reimbursed > 0 ? reimbursed : tx.reimbursed_amount || 0,
  };
}

export function annotateTransactions<T extends AnnotatableTx>(
  transactions: T[],
  state: ClassificationState,
  accounts: LinkedAccountHint[]
): T[] {
  return transactions.map((tx) => annotateTransaction(tx, state, accounts));
}

export function personRules(rules: ClassificationRule[]): ClassificationRule[] {
  return rules.filter(
    (rule) =>
      rule.match_kind === 'person' &&
      Array.isArray(rule.applies_to_categories) &&
      rule.applies_to_categories.length > 0
  );
}

export function categoryMatchesRule(category: string, applies: string[]): boolean {
  const normalized = normalizeBucketId(category) || category;
  return applies.some((item) => (normalizeBucketId(item) || item) === normalized);
}

export function learnedIntentFromCategory(category: string | null | undefined): TransactionIntent | null {
  return intentFromSpendCategory(category);
}
