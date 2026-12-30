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

  if (isP2PName(name, merchantName)) return false;

  if (blob.includes('payment thank you') || blob.includes('autopay')) return true;
  if (blob.includes('credit card payment')) return true;
  if (/\bepayment\b/.test(blob) || /\be-?payment\b/.test(blob)) return true;

  const hasCardBrand = CARD_BRAND_HINTS.some((brand) => {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`).test(blob);
  });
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

const P2P_PREFIX =
  /^(zelle|venmo|paypal|cash app|square cash|apple cash)\s+(payment\s+)?(to|from)\s+/i;

export function isP2PName(name?: string | null, merchantName?: string | null): boolean {
  const blob = merchantBlob(name, merchantName);
  return (
    blob.includes('zelle') ||
    blob.includes('venmo') ||
    blob.includes('paypal') ||
    blob.includes('cash app') ||
    blob.includes('apple cash')
  );
}

/** Drop confirmation codes so Zelle/P2P rows collapse to the person. */
export function stripPaymentNoise(raw: string): string {
  return raw
    .replace(P2P_PREFIX, '')
    .replace(/\b(jpm|conf|confirmation|ref|id)[a-z0-9]{4,}\b/gi, ' ')
    .replace(/\b[a-z]*\d[a-z0-9]{6,}\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function titleCaseMerchant(raw: string): string {
  return raw
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Stable key for same-merchant credit/debit netting and learned rules. */
export function merchantNetKey(name?: string | null, merchantName?: string | null): string {
  const preferred = stripPaymentNoise(normalizeMerchantKey(merchantName || name || ''));
  // Collapse "ROOT INSURANCE" / "Root Insurance" variants.
  if (preferred.includes('root')) return 'root insurance';
  if (preferred.includes('costco')) return 'costco';
  if (preferred.includes('bridgecrest')) return 'bridgecrest';
  if (preferred.includes('learning experience')) return 'the learning experience';
  if (/\bsrp\b/.test(preferred) || preferred.includes('salt river')) return 'srp';
  return preferred || 'unknown';
}

export function merchantDisplayName(name?: string | null, merchantName?: string | null): string {
  const key = merchantNetKey(name, merchantName);
  if (key === 'unknown') return merchantName || name || 'Unknown';
  if (isP2PName(name, merchantName) || key.split(' ').length >= 2) {
    return titleCaseMerchant(key);
  }
  return merchantName || titleCaseMerchant(key);
}

export interface LinkedAccountHint {
  plaid_account_id?: string | null;
  account_type?: string | null;
  account_name?: string | null;
  custom_name?: string | null;
  account_subtype?: string | null;
}

function accountBlob(account: LinkedAccountHint): string {
  return `${account.custom_name || ''} ${account.account_name || ''} ${account.account_subtype || ''}`.toLowerCase();
}

/**
 * Checking outflow that pays a linked credit card, even when the bank only
 * writes the card brand ("Synchrony"). Card-side purchases stay categorized.
 */
export function isLinkedCardPayoff(
  tx: {
    name?: string | null;
    merchant_name?: string | null;
    account_id?: string | null;
  },
  accounts: LinkedAccountHint[]
): boolean {
  if (!accounts.length) return false;
  const source = accounts.find((a) => a.plaid_account_id && a.plaid_account_id === tx.account_id);
  const sourceType = (source?.account_type || '').toLowerCase();
  if (sourceType && sourceType !== 'depository') return false;

  const blob = merchantBlob(tx.name, tx.merchant_name);
  if (!blob.trim()) return false;

  const credits = accounts.filter((a) => (a.account_type || '').toLowerCase() === 'credit');
  for (const card of credits) {
    const label = accountBlob(card);
    if (!label.trim()) continue;
    const tokens = label
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4 && !['card', 'credit', 'visa', 'account'].includes(t));
    if (tokens.some((token) => blob.includes(token))) return true;
    if (CARD_BRAND_HINTS.some((brand) => label.includes(brand) && blob.includes(brand))) {
      return true;
    }
  }
  return false;
}

/** Depository bill-pay that only names the card issuer. */
export function isBareCardBrandPayoff(
  name?: string | null,
  merchantName?: string | null,
  accountType?: string | null
): boolean {
  if ((accountType || '').toLowerCase() !== 'depository') return false;
  const blob = merchantBlob(name, merchantName);
  if (!blob.trim()) return false;
  const hasBrand = CARD_BRAND_HINTS.some((b) => blob.includes(b));
  if (!hasBrand) return false;
  const leftover = CARD_BRAND_HINTS.reduce(
    (text, brand) => text.split(brand).join(' '),
    blob
  )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return leftover.length === 0 || /\b(pmt|pymt|payment|autopay|epay)\b/.test(blob);
}
