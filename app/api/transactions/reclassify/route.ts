import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { computeSystemIntent } from '@/lib/analytics/intent';

const PAGE_SIZE = 500;

/**
 * Re-run system classification on all of the signed-in user's transactions.
 * Updates `transaction_intent` + `is_internal_transfer` only.
 * Does NOT clear `user_intent_override`, category overrides, or dispute flags.
 */
export async function POST() {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const supabase = getServiceSupabase();

    let offset = 0;
    let scanned = 0;
    let updated = 0;
    let unchanged = 0;

    for (;;) {
      const { data: rows, error } = await supabase
        .from('transactions')
        .select(
          'id, amount, name, merchant_name, category, transaction_intent, is_internal_transfer'
        )
        .eq('user_id', user.id)
        .order('id', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) throw error;
      if (!rows || rows.length === 0) break;

      scanned += rows.length;

      for (const row of rows) {
        const intent = computeSystemIntent({
          amount: row.amount,
          name: row.name,
          merchant_name: row.merchant_name,
          category: row.category,
        });
        const isInternal = intent === 'transfer';
        const prevIntent = row.transaction_intent;
        const prevInternal = Boolean(row.is_internal_transfer);

        if (prevIntent === intent && prevInternal === isInternal) {
          unchanged += 1;
          continue;
        }

        const { error: updateError } = await supabase
          .from('transactions')
          .update({
            transaction_intent: intent,
            is_internal_transfer: isInternal,
          })
          .eq('id', row.id)
          .eq('user_id', user.id);

        if (updateError) throw updateError;
        updated += 1;
      }

      if (rows.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    return NextResponse.json({
      status: 'SUCCESS',
      scanned,
      updated,
      unchanged,
    });
  } catch (err) {
    return toErrorResponse(err, 'transactions-reclassify');
  }
}
