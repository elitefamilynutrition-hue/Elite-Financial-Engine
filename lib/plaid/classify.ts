import type { Transaction } from 'plaid';
import { resolveIntent, type TransactionIntent } from '@/lib/analytics/intent';

/**
 * Turns a Plaid transaction into the app's own intent vocabulary.
 *
 * Shared heuristics live in `lib/analytics/intent.ts` + `merchants.ts` so sync-time
 * classification and live dashboard resolution stay aligned.
 */

export interface ClassifiedTransaction {
  is_internal_transfer: boolean;
  transaction_intent: TransactionIntent;
}

function pfcOf(tx: Transaction): { primary?: string; detailed?: string } | null {
  const pfc = (tx as unknown as { personal_finance_category?: { primary?: string; detailed?: string } })
    .personal_finance_category;
  return pfc ?? null;
}

/** Flattened category string for storage, matching what the UI reads. */
export function toCategoryString(tx: Transaction): string | null {
  const pfc = pfcOf(tx);
  if (pfc?.detailed) return pfc.detailed;
  if (pfc?.primary) return pfc.primary;
  return tx.category && tx.category.length > 0 ? tx.category.join(', ') : null;
}

export function classifyPlaidTransaction(tx: Transaction): ClassifiedTransaction {
  const pfc = pfcOf(tx);
  const primary = (pfc?.primary || '').toUpperCase();

  // Money in is never a spend bucket (legacy storage convention: survival + not transfer).
  if (primary === 'INCOME' || Number(tx.amount) < 0) {
    return { is_internal_transfer: false, transaction_intent: 'survival' };
  }

  const intent = resolveIntent({
    amount: tx.amount,
    name: tx.name,
    merchant_name: tx.merchant_name,
    category: toCategoryString(tx),
  });

  return {
    is_internal_transfer: intent === 'transfer',
    transaction_intent: intent,
  };
}
