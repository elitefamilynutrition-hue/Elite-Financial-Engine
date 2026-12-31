export type GodModeRole = '401k' | 'long_term' | 'ignore';

export type AccountLike = {
  id: string;
  account_name?: string | null;
  custom_name?: string | null;
  account_type?: string | null;
  account_subtype?: string | null;
};

export function accountLabel(account: AccountLike): string {
  return `${account.custom_name || ''} ${account.account_name || ''} ${account.account_subtype || ''} ${account.account_type || ''}`.trim();
}

/** Guess an Investment Engine role from Plaid labels. User mapping always wins. */
export function guessGodModeRole(account: AccountLike): GodModeRole | null {
  const blob = accountLabel(account).toLowerCase();
  if (/\b401\s*\(?k\)?\b/.test(blob) || blob.includes('401k')) return '401k';
  if (/\bira\b|\broth\b|\bretirement\b/.test(blob) && !blob.includes('401')) return 'long_term';
  if (
    blob.includes('brokerage') ||
    blob.includes('individual') ||
    blob.includes('investment') ||
    blob.includes('long term') ||
    blob.includes('long-term')
  ) {
    return 'long_term';
  }
  const type = `${account.account_type || ''} ${account.account_subtype || ''}`.toLowerCase();
  if (/investment|brokerage/.test(type)) return 'long_term';
  return null;
}

export function isLikelyCashOrDebtAccount(account: AccountLike): boolean {
  const type = `${account.account_type || ''} ${account.account_subtype || ''}`.toLowerCase();
  return /depository|checking|savings|credit|loan/.test(type);
}

export function accountNeedsInvestmentReview(
  account: AccountLike,
  mappedRole: string | null | undefined
): boolean {
  if (mappedRole) return false;
  return !isLikelyCashOrDebtAccount(account);
}

export function isGodModeRole(value: string | null | undefined): value is GodModeRole {
  return value === '401k' || value === 'long_term' || value === 'ignore';
}
