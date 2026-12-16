/**
 * Merchant / name hints that override bad Plaid PFC labels.
 */

const INSURER_HINTS = [
  'root insurance',
  'root.com',
  'geico',
  'progressive',
  'state farm',
  'allstate',
  'usaa',
  'liberty mutual',
  'farmers insurance',
  'nationwide',
  'travelers insurance',
  'lemonade insurance',
  'erieve',
  'insurance',
] as const;

/** Required living / transport costs that Plaid often miscategorizes. */
const SURVIVAL_MERCHANT_HINTS = [
  'costco',
  'bridgecrest',
  'the learning experience',
  'learning experience',
  'butcherbox',
  'butcher box',
] as const;

/** Subscriptions / lifestyle that should never pad the Survival Floor. */
const CREEP_MERCHANT_HINTS = [
  'whoop',
  'peloton',
  'netflix',
  'spotify',
  'hulu',
  'disney+',
  'disney plus',
  'apple.com/bill',
  'icloud',
] as const;

const CARD_BRAND_HINTS = [
  'american express',
  'amex',
  'chase',
  'citi',
  'citibank',
  'capital one',
  'discover',
  'barclays',
  'synchrony',
  'apple card',
  'wells fargo',
  'bank of america',
  'us bank',
] as const;

export function normalizeMerchantKey(raw: string | null | undefined): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function merchantBlob(name?: string | null, merchantName?: string | null): string {
  return `${name || ''} ${merchantName || ''}`.toLowerCase();
}

export function isInsuranceMerchant(name?: string | null, merchantName?: string | null): boolean {
  const blob = merchantBlob(name, merchantName);
  return INSURER_HINTS.some((hint) => blob.includes(hint));
}

export function isSurvivalMerchantHint(name?: string | null, merchantName?: string | null): boolean {
  const blob = merchantBlob(name, merchantName);
  return SURVIVAL_MERCHANT_HINTS.some((hint) => blob.includes(hint));
}

export function isCreepMerchantHint(name?: string | null, merchantName?: string | null): boolean {
  const blob = merchantBlob(name, merchantName);
  return CREEP_MERCHANT_HINTS.some((hint) => blob.includes(hint));
}

/**
 * Bank UI labels like "To Loan 0400" / "From Loan ****1234" — money moving to/from
 * a loan liability account, not new living spend.
 */
export function isLoanAccountTransfer(name?: string | null, merchantName?: string | null): boolean {
  const blob = merchantBlob(name, merchantName);
  if (!blob.trim()) return false;

  if (/\bto\s+loan\b/.test(blob) || /\bfrom\s+loan\b/.test(blob)) return true;
  if (/\bloan\s+payment\b/.test(blob) && !isSurvivalMerchantHint(name, merchantName)) return true;
  // "To Loan 0400", "LOAN 0400", "Loan - 1234"
  if (/\bloan\b/.test(blob) && /\b\d{3,4}\b/.test(blob) && !isSurvivalMerchantHint(name, merchantName)) {
    return true;
  }
  return false;
}

/**
 * Card balance payoff / ACH settlement — not new spend.
 * Purchases on the card keep their own categories; this only catches paying the card.
 */
export function isCardPayoffTransfer(
  name?: string | null,
  merchantName?: string | null,
  category?: string | null
): boolean {
  const blob = merchantBlob(name, merchantName);
  if (!blob.trim()) return false;

  if (blob.includes('payment thank you') || blob.includes('autopay')) return true;
  if (blob.includes('credit card payment')) return true;
  if (/\bepayment\b/.test(blob) || blob.includes('e payment')) return true;

  const hasCardBrand = CARD_BRAND_HINTS.some((b) => blob.includes(b));
  const cat = (category || '').toUpperCase();
  const loanPfc = cat.includes('LOAN_PAYMENTS');

  // Card brand + any LOAN_PAYMENTS PFC → paying the card, not a purchase.
  if (hasCardBrand && loanPfc) return true;

  if (!hasCardBrand) return false;

  // e.g. "AMERICAN EXPRESS ACH PMT M9790"
  if (/\bach\b/.test(blob) && (/\bpmt\b/.test(blob) || blob.includes('payment'))) return true;
  if (blob.includes('online payment') || blob.includes('web payment') || blob.includes('web id')) {
    return blob.includes('payment') || /\bpmt\b/.test(blob);
  }
  // "Payment to Chase" / "Payment to American Express"
  if (blob.includes('payment to') || blob.includes('payment -') || blob.includes('pmt to')) {
    return true;
  }
  // Bare card-brand bill-pay rows: "AMEX", "CHASE CREDIT CRD"
  if (blob.includes('credit crd') || blob.includes('credit card') || blob.includes('card payment')) {
    return true;
  }

  return false;
}

/** Stable key for same-merchant credit/debit netting. */
export function merchantNetKey(name?: string | null, merchantName?: string | null): string {
  const preferred = normalizeMerchantKey(merchantName || name || '');
  // Collapse "ROOT INSURANCE" / "Root Insurance" variants.
  if (preferred.includes('root')) return 'root insurance';
  if (preferred.includes('costco')) return 'costco';
  if (preferred.includes('bridgecrest')) return 'bridgecrest';
  if (preferred.includes('learning experience')) return 'the learning experience';
  return preferred || 'unknown';
}
