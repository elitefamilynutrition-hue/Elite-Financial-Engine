import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { Products, CountryCode } from 'plaid';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { decryptToken } from '@/lib/crypto';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { readJsonBody, toErrorResponse } from '@/lib/http/api-error';

type LinkType = 'standard' | 'investment';

/**
 * Link modes:
 * - standard: Transactions (bank/card)
 * - investment: Investments (+ Transactions so brokerage cash/activity syncs)
 * - update: pass `item_id` to re-authenticate an existing Plaid item in place
 */
export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await requireActiveSubscription(user);

    const body = await readJsonBody<{ type?: string; item_id?: string }>(request).catch(
      () => ({} as { type?: string; item_id?: string })
    );
    const webhookUrl = process.env.PLAID_WEBHOOK_URL || undefined;

    if (body.item_id && typeof body.item_id === 'string' && body.item_id.trim()) {
      const itemId = body.item_id.trim();
      const service = getServiceSupabase();
      const { data: item, error: itemErr } = await service
        .from('plaid_items')
        .select('item_id, access_token')
        .eq('item_id', itemId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (itemErr || !item?.access_token) {
        return NextResponse.json(
          { error: 'Linked institution not found for this account.' },
          { status: 404 }
        );
      }

      const accessToken = decryptToken(item.access_token);
      const response = await plaidClient.linkTokenCreate({
        user: { client_user_id: user.id },
        client_name: 'Elite Capital Engine',
        country_codes: [CountryCode.Us],
        language: 'en',
        access_token: accessToken,
        ...(webhookUrl ? { webhook: webhookUrl } : {}),
      });

      return NextResponse.json({ ...response.data, link_type: 'update', item_id: itemId });
    }

    const linkType: LinkType = body.type === 'investment' ? 'investment' : 'standard';

    const products =
      linkType === 'investment'
        ? [Products.Investments, Products.Transactions]
        : [Products.Transactions];

    const response = await plaidClient.linkTokenCreate({
      user: { client_user_id: user.id },
      client_name: 'Elite Capital Engine',
      products,
      country_codes: [CountryCode.Us],
      language: 'en',
      ...(webhookUrl ? { webhook: webhookUrl } : {}),
    });

    return NextResponse.json({ ...response.data, link_type: linkType });
  } catch (error: unknown) {
    const apiRes = toErrorResponse(error, 'plaid-link-token');
    if (apiRes.status !== 500) return apiRes;
    const err = error as { response?: { data?: { error_message?: string } }; message?: string };
    console.error('Error creating link token:', err?.response?.data || err.message || error);
    return NextResponse.json(
      { error: err?.response?.data?.error_message || err.message || 'Failed to create link token' },
      { status: 500 }
    );
  }
}
