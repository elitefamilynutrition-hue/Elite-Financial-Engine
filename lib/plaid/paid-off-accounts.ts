import type { SupabaseClient } from '@supabase/supabase-js';

export interface PaidOffAccountRef {
  plaid_account_id: string;
  account_name: string;
}

export interface PaidOffUpsertRow {
  plaid_account_id: string;
  account_name: string;
  current_balance: number;
}

/**
 * Keep a user-marked paid-off loan at $0 even when Plaid still reports a
 * stale remaining balance or rotates the account id under the same name.
 */
export function applyPaidOffBalanceOverrides<T extends PaidOffUpsertRow>(
  payload: T[],
  paidOff: PaidOffAccountRef[]
): T[] {
  if (paidOff.length === 0) return payload;

  const ids = new Set(paidOff.map((row) => row.plaid_account_id));
  const names = new Set(paidOff.map((row) => row.account_name).filter(Boolean));

  return payload.map((row) => {
    if (ids.has(row.plaid_account_id) || names.has(row.account_name)) {
      return { ...row, current_balance: 0 };
    }
    return row;
  });
}

export function carriedPaidOffAccountIds(
  payload: PaidOffUpsertRow[],
  paidOff: PaidOffAccountRef[]
): string[] {
  if (paidOff.length === 0) return [];

  const paidOffIds = new Set(paidOff.map((row) => row.plaid_account_id));
  const paidOffNames = new Set(paidOff.map((row) => row.account_name).filter(Boolean));

  return payload
    .filter(
      (row) =>
        paidOffNames.has(row.account_name) && !paidOffIds.has(row.plaid_account_id)
    )
    .map((row) => row.plaid_account_id);
}

export async function loadPaidOffAccountRefs(
  supabase: SupabaseClient,
  userId: string
): Promise<PaidOffAccountRef[]> {
  const { data, error } = await supabase
    .from('financial_accounts')
    .select('plaid_account_id, account_name')
    .eq('user_id', userId)
    .eq('status', 'paid_off');

  if (error) {
    console.warn('[Plaid Sync] Paid-off account lookup skipped:', error.message);
    return [];
  }

  return (data || [])
    .filter((row) => row.plaid_account_id)
    .map((row) => ({
      plaid_account_id: String(row.plaid_account_id),
      account_name: String(row.account_name || ''),
    }));
}

export async function stampCarriedPaidOffAccounts(
  supabase: SupabaseClient,
  userId: string,
  plaidAccountIds: string[]
): Promise<void> {
  if (plaidAccountIds.length === 0) return;

  const { error } = await supabase
    .from('financial_accounts')
    .update({
      status: 'paid_off',
      current_balance: 0,
      paid_off_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .in('plaid_account_id', plaidAccountIds);

  if (error) {
    console.warn('[Plaid Sync] Failed to carry paid-off status:', error.message);
  }
}

export async function preservePaidOffOnUpsert<T extends PaidOffUpsertRow>(
  supabase: SupabaseClient,
  userId: string,
  payload: T[]
): Promise<T[]> {
  const paidOff = await loadPaidOffAccountRefs(supabase, userId);
  return applyPaidOffBalanceOverrides(payload, paidOff);
}
