import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';

interface AccountPatchBody {
  action?: 'mark_paid_off' | 'reactivate';
  freed_monthly_cashflow?: number;
}

function isLiabilityType(accountType: string | null | undefined): boolean {
  const type = (accountType || '').toLowerCase();
  return type === 'loan' || type === 'credit';
}

/**
 * Mark a linked Plaid loan/card paid off, or restore it to the active sheet.
 * Sync keeps paid-off rows at $0 even if the institution still reports them.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const { id } = await context.params;
    if (!id) throw ApiError.badRequest('Account id required.');

    const body = await readJsonBody<AccountPatchBody>(request);
    if (body.action !== 'mark_paid_off' && body.action !== 'reactivate') {
      throw ApiError.badRequest('action must be mark_paid_off or reactivate.');
    }

    const supabase = getServiceSupabase();
    const { data: existing, error: lookupError } = await supabase
      .from('financial_accounts')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!existing) throw ApiError.notFound('Account not found.');
    if (!isLiabilityType(existing.account_type)) {
      throw ApiError.badRequest('Only linked loans and credit accounts can be marked paid off.');
    }

    const now = new Date().toISOString();
    const patch =
      body.action === 'mark_paid_off'
        ? {
            status: 'paid_off',
            current_balance: 0,
            paid_off_at: now,
            freed_monthly_cashflow: Math.max(0, Number(body.freed_monthly_cashflow || 0)),
            updated_at: now,
          }
        : {
            status: 'active',
            paid_off_at: null,
            updated_at: now,
          };

    const { data: updated, error: updateError } = await supabase
      .from('financial_accounts')
      .update(patch)
      .eq('id', id)
      .eq('user_id', user.id)
      .select('*')
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updated) throw ApiError.notFound('Account not found.');

    return NextResponse.json({ status: 'SUCCESS', account: updated });
  } catch (error) {
    return toErrorResponse(error, 'account-payoff');
  }
}
