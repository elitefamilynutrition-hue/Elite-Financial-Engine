import { plaidClient } from '@/lib/plaid';
import { getServiceSupabase } from '@/lib/supabase-admin';

/**
 * Upserts current investment holdings for one Plaid item.
 * Institutions without Investments product return null (expected).
 */
export async function syncInvestmentHoldings({
  accessToken,
  userId,
  itemId,
}: {
  accessToken: string;
  userId: string;
  itemId: string;
}): Promise<number | null> {
  let response;
  try {
    response = await plaidClient.investmentsHoldingsGet({
      access_token: accessToken,
    });
  } catch {
    return null;
  }

  const holdings = response.data.holdings || [];
  const securities = response.data.securities || [];
  const secById = new Map(securities.map((s) => [s.security_id, s]));

  if (holdings.length === 0) {
    // Clear stale rows for this item when broker returns empty book.
    const supabase = getServiceSupabase();
    await supabase
      .from('investment_holdings')
      .delete()
      .eq('user_id', userId)
      .eq('plaid_item_id', itemId);
    return 0;
  }

  const now = new Date().toISOString();
  const payload = holdings.map((h) => {
    const sec = h.security_id ? secById.get(h.security_id) : undefined;
    const symbol =
      (sec?.ticker_symbol || sec?.cusip || sec?.isin || '').trim() || null;
    return {
      user_id: userId,
      plaid_item_id: itemId,
      account_id: h.account_id,
      security_id: h.security_id || `unknown-${h.account_id}-${symbol || 'x'}`,
      symbol,
      name: sec?.name || null,
      quantity: h.quantity ?? null,
      institution_price: h.institution_price ?? null,
      institution_value: h.institution_value ?? null,
      cost_basis: h.cost_basis ?? null,
      iso_currency_code: h.iso_currency_code || sec?.iso_currency_code || null,
      security_type: sec?.type || null,
      close_price: sec?.close_price ?? null,
      synced_at: now,
    };
  });

  const supabase = getServiceSupabase();

  // Replace item book atomically-ish: delete then upsert.
  await supabase
    .from('investment_holdings')
    .delete()
    .eq('user_id', userId)
    .eq('plaid_item_id', itemId);

  const { error } = await supabase.from('investment_holdings').upsert(payload, {
    onConflict: 'user_id,account_id,security_id',
  });
  if (error) throw error;

  return payload.length;
}
