import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';

interface ManualAccountPatchBody {
  action?: 'mark_paid_off' | 'reactivate' | 'update';
  current_balance?: number;
  interest_rate?: number;
  minimum_payment?: number;
  freed_monthly_cashflow?: number;
  account_name?: string;
  institution_name?: string | null;
}

/**
 * Update, mark paid off, or delete a single manual liability scoped to the signed-in user.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const { id } = await context.params;
    if (!id) throw ApiError.badRequest('Manual account id is required.');

    const body = await readJsonBody<ManualAccountPatchBody>(request);
    const supabase = getServiceSupabase();

    const { data: existing, error: lookupError } = await supabase
      .from('manual_accounts')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!existing) throw ApiError.notFound('Manual account not found.');

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: now };

    if (body.action === 'mark_paid_off') {
      const freed =
        body.freed_monthly_cashflow !== undefined
          ? Math.max(0, Number(body.freed_monthly_cashflow))
          : Math.max(0, Number(existing.minimum_payment || 0));
      patch.status = 'paid_off';
      patch.current_balance = 0;
      patch.paid_off_at = now;
      patch.freed_monthly_cashflow = freed;
    } else if (body.action === 'reactivate') {
      patch.status = 'active';
      patch.paid_off_at = null;
      if (body.current_balance !== undefined) {
        patch.current_balance = Math.max(0, Number(body.current_balance));
      }
    } else {
      if (body.account_name !== undefined) patch.account_name = String(body.account_name).trim();
      if (body.institution_name !== undefined) patch.institution_name = body.institution_name;
      if (body.current_balance !== undefined) {
        const bal = Math.max(0, Number(body.current_balance));
        patch.current_balance = bal;
        if (bal <= 0) {
          patch.status = 'paid_off';
          patch.paid_off_at = now;
          patch.freed_monthly_cashflow = Math.max(
            0,
            Number(body.freed_monthly_cashflow ?? existing.minimum_payment ?? 0)
          );
        }
      }
      if (body.interest_rate !== undefined) patch.interest_rate = Math.max(0, Number(body.interest_rate));
      if (body.minimum_payment !== undefined) patch.minimum_payment = Math.max(0, Number(body.minimum_payment));
      if (body.freed_monthly_cashflow !== undefined) {
        patch.freed_monthly_cashflow = Math.max(0, Number(body.freed_monthly_cashflow));
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from('manual_accounts')
      .update(patch)
      .eq('id', id)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updateError) throw updateError;
    return NextResponse.json({ status: 'SUCCESS', account: updated });
  } catch (error) {
    return toErrorResponse(error, 'manual-accounts-patch');
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const { id } = await context.params;
    if (!id) throw ApiError.badRequest('Manual account id is required.');

    const supabase = getServiceSupabase();
    const { error } = await supabase
      .from('manual_accounts')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ status: 'SUCCESS', deleted: id });
  } catch (error) {
    return toErrorResponse(error, 'manual-accounts-delete');
  }
}
