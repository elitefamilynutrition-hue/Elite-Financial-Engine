/**
 * Single source of truth for how a transaction is bucketed.
 *
 * Precedence: user override → reimbursed/business → card/loan-account moves (transfer) →
 * insurer / survival-merchant hints → creep-merchant hints → Plaid category →
 * stored DB intent → transfer flags → keywords → survival default.
 *
 * Card *purchases* keep survival/creep from PFC/merchant. Paying the card
 * (ACH PMT / autopay) or "To Loan ####" is transfer so we never double-count.
 */

import {
  isCardPayoffTransfer,
  isCreepMerchantHint,
  isInsuranceMerchant,
  isLoanAccountTransfer,
  isP2PName,
  isSurvivalMerchantHint,
} from '@/lib/analytics/merchants';
import { intentFromSpendCategory, pfcPrimaryFromCategory } from '@/lib/analytics/category-buckets';

export type TransactionIntent = 'survival' | 'creep' | 'offense' | 'transfer';

export type OverrideReason = 'one_off' | 'gift' | 'reimbursed' | 'business' | 'miscategorized';

export interface ClassifiableTransaction {
  amount: number | string | null;
  name?: string | null;
  merchant_name?: string | null;
  category?: string | null;
  /** Wins over synced `category` for intent + burn bucketing when set. */
  user_category_override?: string | null;
  transaction_intent?: string | null;
  is_internal_transfer?: boolean | null;
  user_intent_override?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  pending?: boolean | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
  learned_intent?: string | null;
  linked_card_payoff?: boolean | null;
  reimbursed_amount?: number | null;
}

/** Effective category string for analytics (user override wins). */
export function effectiveCategory(tx: {
  category?: string | null;
  user_category_override?: string | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
}): string | null {
  const spend = (tx.user_spend_category || tx.learned_spend_category || '').trim();
  if (spend) return spend;
  const override = (tx.user_category_override || '').trim();
  if (override) return override;
  const raw = (tx.category || '').trim();
  return raw || null;
}

const SURVIVAL_DETAILED = new Set([
  'FOOD_AND_DRINK_GROCERIES',
  'RENT_AND_UTILITIES_RENT',
  'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
  'RENT_AND_UTILITIES_INTERNET_AND_CABLE',
  'RENT_AND_UTILITIES_WATER',
  'RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT',
  'RENT_AND_UTILITIES_TELEPHONE',
  'MEDICAL_PRIMARY_CARE',
  'MEDICAL_PHARMACIES_AND_SUPPLEMENTS',
  'INSURANCE_INSURANCE',
  'GENERAL_SERVICES_INSURANCE',
]);

const SURVIVAL_PRIMARY = new Set([
  'RENT_AND_UTILITIES',
  'MEDICAL',
  'INSURANCE',
  'GOVERNMENT_AND_NON_PROFIT',
  'BANK_FEES',
]);

const CREEP_PRIMARY = new Set([
  'FOOD_AND_DRINK',
  'ENTERTAINMENT',
  'TRAVEL',
  'GENERAL_MERCHANDISE',
  'PERSONAL_CARE',
  'GENERAL_SERVICES',
  'HOME_IMPROVEMENT',
]);

/** CC payoff / mortgage ACH — money movement, not new lifestyle burn. */
const LOAN_PAYMENT_TRANSFER_DETAILED = new Set([
  'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
  'LOAN_PAYMENTS_MORTGAGE_PAYMENT',
  'LOAN_PAYMENTS_OTHER_PAYMENT',
]);

/** Required installment service that still belongs on the emergency floor. */
const LOAN_PAYMENT_SURVIVAL_DETAILED = new Set([
  'LOAN_PAYMENTS_CAR_PAYMENT',
  'LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT',
]);

/**
 * Plaid's personal finance categories are far more reliable than substring
 * matching on merchant names. When present, they win.
 */
export const PLAID_TRANSFER_CATEGORIES: readonly string[] = [
  'TRANSFER_OUT_ACCOUNT_TRANSFER',
  'TRANSFER_OUT_SAVINGS',
  'TRANSFER_IN_ACCOUNT_TRANSFER',
  'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
  'LOAN_PAYMENTS_MORTGAGE_PAYMENT',
  'LOAN_PAYMENTS_OTHER_PAYMENT',
];

/**
 * Infer intent from stored Plaid PFC (mirrors lib/plaid/classify.ts).
 * Returns null when the category is too weak to decide.
 */
export function inferIntentFromCategory(
  category: string | null | undefined
): TransactionIntent | null {
  const code = (category || '').split(',')[0].trim().toUpperCase();
  if (!code) return null;

  if (
    PLAID_TRANSFER_CATEGORIES.some((c) => code.includes(c)) ||
    code.startsWith('TRANSFER_IN') ||
    code.startsWith('TRANSFER_OUT')
  ) {
    return 'transfer';
  }

  if (code.includes('INSURANCE')) return 'survival';

  if (code.startsWith('TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS')) {
    return 'offense';
  }

  if (code.startsWith('LOAN_PAYMENTS')) {
    if (LOAN_PAYMENT_TRANSFER_DETAILED.has(code)) return 'transfer';
    // Auto / student installment only — known living-cost debt service.
    // Generic LOAN_PAYMENTS (and "To Loan ####") stay transfer via name/PFC above.
    if (LOAN_PAYMENT_SURVIVAL_DETAILED.has(code)) return 'survival';
    return 'transfer';
  }

  if (SURVIVAL_DETAILED.has(code)) return 'survival';

  const primary = pfcPrimaryFromCategory(code);
  if (SURVIVAL_PRIMARY.has(primary)) return 'survival';
  if (CREEP_PRIMARY.has(primary)) return 'creep';

  return null;
}

/** Keywords that indicate the outflow is NOT baseline living cost. */
export const DISCRETIONARY_KEYWORDS: readonly string[] = [
  'entertainment',
  'travel',
  'dining',
  'gifts',
  'spotify',
  'subscription',
  'restaurant',
  'amusement',
  'recreation',
  'shops',
  'shopping',
  'food and drink',
];

/** Keywords that indicate money movement rather than money spent. */
export const NON_OPERATIONAL_KEYWORDS: readonly string[] = [
  'transfer',
  'payment',
  'credit card',
  'deposit',
  'wire',
  'investment',
  'payroll',
  'brokerage',
  'down payment',
  'thank you',
  'autopay',
];

function haystack(tx: ClassifiableTransaction): string {
  return `${effectiveCategory(tx) || ''} ${tx.name || ''} ${tx.merchant_name || ''}`.toLowerCase();
}

export function matchesAny(tx: ClassifiableTransaction, keywords: readonly string[]): boolean {
  const text = haystack(tx);
  return keywords.some((keyword) => text.includes(keyword));
}

function asIntent(value: string | null | undefined): TransactionIntent | null {
  if (value === 'transfer' || value === 'offense' || value === 'creep' || value === 'survival') {
    return value;
  }
  return null;
}

/** True when the row represents money moving between the user's own accounts. */
export function isInternalTransfer(tx: ClassifiableTransaction): boolean {
  if (tx.is_internal_transfer) return true;
  if (asIntent(tx.user_intent_override) === 'transfer') return true;
  if (asIntent(tx.transaction_intent) === 'transfer') return true;
  if (isLoanAccountTransfer(tx.name, tx.merchant_name)) return true;
  if (tx.linked_card_payoff) return true;
  if (isCardPayoffTransfer(tx.name, tx.merchant_name, effectiveCategory(tx))) return true;
  const cat = (effectiveCategory(tx) || '').toUpperCase();
  if (PLAID_TRANSFER_CATEGORIES.some((c) => cat.includes(c))) {
    return true;
  }
  // Avoid bare "payment" alone — that false-positives loan servicers (Bridgecrest).
  const blob = haystack(tx);
  if (blob.includes('thank you') || blob.includes('autopay')) return true;
  if (blob.includes('credit card') && blob.includes('payment')) return true;
  if (blob.includes('transfer') || blob.includes('wire') || blob.includes('deposit')) return true;
  if (blob.includes('brokerage') || blob.includes('payroll')) return true;
  return false;
}

/**
 * System intent from name / merchant / Plaid category only.
 * Ignores user overrides and any previously stored `transaction_intent` —
 * used when rewriting DB labels after rule changes (reclassify).
 */
export function computeSystemIntent(tx: ClassifiableTransaction): TransactionIntent {
  return resolveIntent({
    amount: tx.amount,
    name: tx.name,
    merchant_name: tx.merchant_name,
    category: tx.category,
    user_category_override: null,
    transaction_intent: null,
    is_internal_transfer: false,
    user_intent_override: null,
    exclude_from_burn: null,
    override_reason: null,
    user_spend_category: null,
    learned_spend_category: null,
    learned_intent: null,
    linked_card_payoff: null,
    reimbursed_amount: null,
  });
}

/**
 * Resolves the bucket for a single transaction.
 * User override always wins when set.
 */
export function resolveIntent(tx: ClassifiableTransaction): TransactionIntent {
  const override = asIntent(tx.user_intent_override);
  if (override) return override;

  const fromUserSpend = intentFromSpendCategory(tx.user_spend_category);
  if (fromUserSpend) return fromUserSpend;

  const learned = asIntent(tx.learned_intent);
  if (learned) return learned;

  const fromLearnedSpend = intentFromSpendCategory(tx.learned_spend_category);
  if (fromLearnedSpend) return fromLearnedSpend;

  // Partial splits stay in the original spend bucket; only unmatched full reimbursements drop out.
  if (
    (tx.override_reason === 'reimbursed' || tx.override_reason === 'business') &&
    !(Number(tx.reimbursed_amount || 0) > 0)
  ) {
    return 'transfer';
  }

  const category = effectiveCategory(tx);

  // "To Loan 0400" / similar bank loan-account moves — never pad the floor.
  if (isLoanAccountTransfer(tx.name, tx.merchant_name)) {
    return 'transfer';
  }

  // Paying the credit card ≠ new spend (charges already categorized on the card).
  if (tx.linked_card_payoff || isCardPayoffTransfer(tx.name, tx.merchant_name, category)) {
    return 'transfer';
  }

  // Insurers are survival even when Plaid/DB stored creep + GENERAL_SERVICES_INSURANCE.
  if (
    isInsuranceMerchant(tx.name, tx.merchant_name) ||
    (category || '').toUpperCase().includes('INSURANCE')
  ) {
    return 'survival';
  }

  // Merchant hints beat bad PFC (Costco merchandise→creep, WHOOP→survival default, etc.).
  // Survival servicers (Bridgecrest) win even if PFC is generic LOAN_PAYMENTS_OTHER.
  if (isCreepMerchantHint(tx.name, tx.merchant_name)) return 'creep';
  if (isSurvivalMerchantHint(tx.name, tx.merchant_name)) return 'survival';

  // Prefer live PFC inference over a possibly stale synced transaction_intent.
  // P2P rent / split payments are often tagged TRANSFER_OUT; keep them classifiable.
  const fromCategory = inferIntentFromCategory(category);
  if (fromCategory && !(fromCategory === 'transfer' && isP2PName(tx.name, tx.merchant_name))) {
    return fromCategory;
  }

  const explicit = asIntent(tx.transaction_intent);
  if (explicit) return explicit;

  if (tx.is_internal_transfer && !isP2PName(tx.name, tx.merchant_name)) return 'transfer';
  if (isInternalTransfer(tx) && !isP2PName(tx.name, tx.merchant_name)) return 'transfer';
  if (matchesAny(tx, DISCRETIONARY_KEYWORDS)) return 'creep';

  return 'survival';
}

/** Excluded from Category Burn and Survival Floor analytics. */
export function isExcludedFromBurn(tx: ClassifiableTransaction): boolean {
  if (Number(tx.reimbursed_amount || 0) > 0 && tx.override_reason === 'reimbursed') {
    return false;
  }
  if (tx.exclude_from_burn && !(Number(tx.reimbursed_amount || 0) > 0)) return true;
  const reason = tx.override_reason;
  if (reason === 'reimbursed' && Number(tx.reimbursed_amount || 0) > 0) return false;
  return reason === 'one_off' || reason === 'reimbursed' || reason === 'business';
}

/** Only survival-bucket outflows that are not disputed away. */
export function isSurvivalSpend(tx: ClassifiableTransaction): boolean {
  const amount = Number(tx.amount || 0);
  if (amount <= 0) return false;
  if (isExcludedFromBurn(tx)) return false;
  if (tx.pending) return false;
  return resolveIntent(tx) === 'survival';
}

/** Counts toward Category Burn bars (survival + creep, not transfer/offense/excluded). */
export function countsTowardCategoryBurn(tx: ClassifiableTransaction): boolean {
  const amount = Number(tx.amount || 0);
  if (amount <= 0) return false;
  if (isExcludedFromBurn(tx)) return false;
  if (tx.pending) return false;
  const intent = resolveIntent(tx);
  return intent === 'survival' || intent === 'creep';
}

export function isWithinWindow(date: string | null | undefined, since: Date): boolean {
  if (!date) return false;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed >= since;
}
