import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { accrueManualLoan, addDays, cycleKey, isoDate } from '@/lib/analytics/manual-loan';

interface ManualAccountPatchBody {
  action?:
    | 'mark_paid_off'
    | 'reactivate'
    | 'update'
    | 'log_payment'
    | 'verify_payment'
    | 'snooze_payment';
  current_balance?: number;
  interest_rate?: number;
  minimum_payment?: number;
  due_date_day?: number;
  freed_monthly_cashflow?: number;
  account_name?: string;
  institution_name?: string | null;
  amount?: number;
  payment_type?: 'standard' | 'principal';
  matched_transaction_id?: string | null;
}

function clampDueDay(value: unknown): number | null {
  const day = Math.round(Number(value));
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  return day;
}

/**
 * Update, accrue/pay, verify, mark paid off, or delete a manual liability.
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
    const today = isoDate();
    const patch: Record<string, unknown> = { updated_at: now };

    if (body.action === 'mark_paid_off') {
      const freed =
        body.freed_monthly_cashflow !== undefined
          ? Math.max(0, Number(body.freed_monthly_cashflow))
          : Math.max(0, Number(existing.minimum_payment || 0));
      patch.status = 'paid_off';
      patch.current_balance = 0;
      patch.paid_off_at = now;
      patch.balance_as_of = now;
      patch.freed_monthly_cashflow = freed;
      patch.last_verified_cycle = cycleKey(today);
    } else if (body.action === 'reactivate') {
      patch.status = 'active';
      patch.paid_off_at = null;
      if (body.current_balance !== undefined) {
        patch.current_balance = Math.max(0, Number(body.current_balance));
        patch.balance_as_of = now;
      }
    } else if (body.action === 'snooze_payment') {
      patch.payment_prompt_snoozed_until = addDays(today, 1);
    } else if (body.action === 'log_payment' || body.action === 'verify_payment') {
      const amount = Math.max(
        0,
        Number(
          body.amount ??
            (body.action === 'verify_payment' ? existing.minimum_payment : 0)
        )
      );
      if (amount <= 0) throw ApiError.badRequest('Payment amount is required.');

      const live = accrueManualLoan(existing, today);
      const newBalance = Math.max(0, live.live_balance - amount);
      patch.current_balance = newBalance;
      patch.balance_as_of = now;
      patch.last_payment_on = today;
      patch.last_verified_cycle = cycleKey(today);
      patch.payment_prompt_snoozed_until = null;
      if (body.matched_transaction_id) {
        patch.last_matched_tx_id = String(body.matched_transaction_id);
      }
      if (newBalance <= 0.5) {
        patch.status = 'paid_off';
        patch.current_balance = 0;
        patch.paid_off_at = now;
        patch.freed_monthly_cashflow = Math.max(
          0,
          Number(body.freed_monthly_cashflow ?? existing.minimum_payment ?? 0)
        );
      }

      const { error: txError } = await supabase.from('manual_account_transactions').insert({
        user_id: user.id,
        manual_account_id: id,
        transaction_date: today,
        amount,
        transaction_type:
          body.payment_type === 'principal' ? 'lump_sum_strike' : 'standard_payment',
        notes: body.matched_transaction_id
          ? `Verified against bank debit ${body.matched_transaction_id}`
          : 'User-verified payment',
      });
      if (txError) throw txError;
    } else {
      if (body.account_name !== undefined) patch.account_name = String(body.account_name).trim();
      if (body.institution_name !== undefined) patch.institution_name = body.institution_name;
      if (body.current_balance !== undefined) {
        const bal = Math.max(0, Number(body.current_balance));
        patch.current_balance = bal;
        patch.balance_as_of = now;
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
      if (body.minimum_payment !== undefined) {
        patch.minimum_payment = Math.max(0, Number(body.minimum_payment));
      }
      if (body.due_date_day !== undefined) {
        const dueDay = clampDueDay(body.due_date_day);
        if (!dueDay) throw ApiError.badRequest('Due day must be between 1 and 31.');
        patch.due_date_day = dueDay;
      }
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
