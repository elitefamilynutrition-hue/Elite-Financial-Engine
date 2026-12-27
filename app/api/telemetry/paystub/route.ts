import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { normalizePaystubDraft, validatePaystubDraft } from '@/lib/paystub/draft';
import { persistConfirmedPaystub } from '@/lib/paystub/persist';

export async function POST(request: Request) {
  try {
    const authSupabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await authSupabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized session.' }, { status: 401 });
    }

    await requireActiveSubscription(user);

    const limited = checkRateLimit(`paystub-confirm:${user.id}`, 20, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const body = await readJsonBody<{ draft?: Record<string, unknown> }>(request);
    if (!body.draft || typeof body.draft !== 'object') {
      return NextResponse.json({ error: 'Confirm the extracted paystub fields before saving.' }, { status: 400 });
    }

    const draft = normalizePaystubDraft(body.draft);
    const invalid = validatePaystubDraft(draft);
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }

    const saved = await persistConfirmedPaystub(user.id, draft);

    return NextResponse.json({
      status: 'SUCCESS',
      record: saved.record,
      deduplicated: saved.deduplicated,
    });
  } catch (error: unknown) {
    return toErrorResponse(error, 'telemetry-paystub');
  }
}
