import type { SupabaseClient } from '@supabase/supabase-js';

export type PlaidItemStatus = 'unknown' | 'healthy' | 'login_required' | 'error';

export const PLAID_LOGIN_ERROR_CODES = [
  'ITEM_LOGIN_REQUIRED',
  'ITEM_LOCKED',
  'PENDING_EXPIRATION',
  'PENDING_DISCONNECT',
  'USER_PERMISSION_REVOKED',
  'INVALID_ACCESS_TOKEN',
] as const;

export interface PlaidItemHealthRow {
  item_id: string;
  institution_name: string | null;
  item_status: PlaidItemStatus;
  last_synced_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
}

export interface PlaidReauthItem {
  item_id: string;
  institution_name: string | null;
  error_code: string | null;
  message: string;
}

export function classifyPlaidItemError(errorCode: string | null | undefined): PlaidItemStatus {
  if (!errorCode) return 'error';
  return (PLAID_LOGIN_ERROR_CODES as readonly string[]).includes(errorCode)
    ? 'login_required'
    : 'error';
}

export function webhookCodeToItemStatus(
  webhookType: string | undefined,
  webhookCode: string | undefined
): PlaidItemStatus | null {
  if (webhookType !== 'ITEM') return null;
  if (
    webhookCode === 'ERROR' ||
    webhookCode === 'PENDING_EXPIRATION' ||
    webhookCode === 'PENDING_DISCONNECT' ||
    webhookCode === 'USER_PERMISSION_REVOKED'
  ) {
    return webhookCode === 'ERROR' ? 'error' : 'login_required';
  }
  if (webhookCode === 'LOGIN_REPAIRED' || webhookCode === 'NEW_ACCOUNTS_AVAILABLE') {
    return 'healthy';
  }
  return null;
}

export function toReauthItems(rows: PlaidItemHealthRow[]): PlaidReauthItem[] {
  return rows
    .filter((row) => row.item_status === 'login_required' || row.item_status === 'error')
    .map((row) => ({
      item_id: row.item_id,
      institution_name: row.institution_name,
      error_code: row.last_error_code,
      message:
        row.last_error_message ||
        (row.item_status === 'login_required'
          ? 'This bank connection needs to be re-linked.'
          : 'This bank connection failed its last sync.'),
    }));
}

export async function stampPlaidItemHealth(
  supabase: SupabaseClient,
  itemId: string,
  userId: string,
  patch: {
    item_status: PlaidItemStatus;
    last_synced_at?: string | null;
    last_error_code?: string | null;
    last_error_message?: string | null;
  }
): Promise<void> {
  const { error } = await supabase
    .from('plaid_items')
    .update({
      item_status: patch.item_status,
      last_synced_at: patch.last_synced_at ?? undefined,
      last_error_code: patch.last_error_code ?? null,
      last_error_message: patch.last_error_message ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('item_id', itemId)
    .eq('user_id', userId);

  if (error) {
    console.warn(`[Plaid Health] Could not persist item ${itemId}:`, error.message);
  }
}

export async function loadPlaidItemHealth(
  supabase: SupabaseClient,
  userId: string
): Promise<PlaidItemHealthRow[]> {
  const { data, error } = await supabase
    .from('plaid_items')
    .select('item_id, institution_name, item_status, last_synced_at, last_error_code, last_error_message')
    .eq('user_id', userId);

  if (error) {
    console.warn('[Plaid Health] Load skipped:', error.message);
    return [];
  }

  return (data || []).map((row) => ({
    item_id: String(row.item_id),
    institution_name: (row.institution_name as string | null) ?? null,
    item_status: (row.item_status as PlaidItemStatus) || 'unknown',
    last_synced_at: (row.last_synced_at as string | null) ?? null,
    last_error_code: (row.last_error_code as string | null) ?? null,
    last_error_message: (row.last_error_message as string | null) ?? null,
  }));
}
