import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { loadClassificationState } from '@/lib/data/classification-state';

export async function GET() {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const state = await loadClassificationState(user.id);
    return NextResponse.json({ status: 'SUCCESS', ...state });
  } catch (error) {
    return toErrorResponse(error, 'classification-rules');
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const body = await readJsonBody<{ id?: string }>(request);
    if (!body.id) throw ApiError.badRequest('Rule id is required.');

    const supabase = getServiceSupabase();
    const { error } = await supabase
      .from('classification_rules')
      .delete()
      .eq('id', body.id)
      .eq('user_id', user.id);
    if (error) throw error;
    return NextResponse.json({ status: 'SUCCESS' });
  } catch (error) {
    return toErrorResponse(error, 'classification-rules');
  }
}
