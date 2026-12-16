import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';

interface DismissBody {
  outflow_id?: string;
  /** Omit / null = dismiss all candidates for this charge (stop asking). */
  credit_id?: string | null;
}

/**
 * Persist "not related" for a Survival Floor charge↔credit prompt.
 * Survives refresh so the same pair / outflow is not re-asked.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const body = await readJsonBody<DismissBody>(request);
    const outflowId = (body.outflow_id || '').trim();
    if (!outflowId) throw ApiError.badRequest('outflow_id is required.');

    const creditId =
      body.credit_id === undefined || body.credit_id === null || body.credit_id === ''
        ? null
        : String(body.credit_id).trim();

    const supabase = getServiceSupabase();

    const { data: outflow, error: outflowErr } = await supabase
      .from('transactions')
      .select('id')
      .eq('id', outflowId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (outflowErr) throw outflowErr;
    if (!outflow) throw ApiError.notFound('Outflow transaction not found.');

    if (creditId) {
      const { data: credit, error: creditErr } = await supabase
        .from('transactions')
        .select('id')
        .eq('id', creditId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (creditErr) throw creditErr;
      if (!credit) throw ApiError.notFound('Credit transaction not found.');
    }

    let existingQuery = supabase
      .from('survival_correlation_dismissals')
      .select('id')
      .eq('user_id', user.id)
      .eq('outflow_tx_id', outflowId);

    existingQuery =
      creditId == null
        ? existingQuery.is('credit_tx_id', null)
        : existingQuery.eq('credit_tx_id', creditId);

    const { data: existing, error: existingErr } = await existingQuery.maybeSingle();
    if (existingErr) throw existingErr;
    if (existing) {
      return NextResponse.json({ status: 'SUCCESS', dismissed: true, already: true });
    }

    const { error: insertError } = await supabase.from('survival_correlation_dismissals').insert({
      user_id: user.id,
      outflow_tx_id: outflowId,
      credit_tx_id: creditId,
    });
    if (insertError) throw insertError;

    return NextResponse.json({ status: 'SUCCESS', dismissed: true });
  } catch (err) {
    return toErrorResponse(err, 'correlation-dismiss');
  }
}
