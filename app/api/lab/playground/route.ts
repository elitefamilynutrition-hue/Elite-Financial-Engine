import { NextResponse } from 'next/server';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { loadOptionsDashboard } from '@/lib/lab/options/ledger';
import { runShadowScan } from '@/lib/lab/options/scan';

export const maxDuration = 300;

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

export async function GET() {
  try {
    const user = await gate();
    const dashboard = await loadOptionsDashboard(user.id);
    return NextResponse.json({ status: 'SUCCESS', ...dashboard });
  } catch (error) {
    return toErrorResponse(error, 'lab-playground-get');
  }
}

export async function POST(request: Request) {
  try {
    const user = await gate();
    const limited = checkRateLimit(`lab-playground:${user.id}`, 12, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const body = await readJsonBody<{
      action?: string;
      target_date?: string;
      lesson?: string;
      candidate_id?: string;
    }>(request);
    const action = body.action || '';
    const supabase = getServiceSupabase();

    if (action === 'scan') {
      const result = await runShadowScan(user.id, body.target_date);
      const dashboard = await loadOptionsDashboard(user.id);
      return NextResponse.json({ status: 'SUCCESS', scan: result, ...dashboard });
    }

    if (action === 'save_weekly') {
      const dashboard = await loadOptionsDashboard(user.id);
      const weekEnding = new Date().toISOString().slice(0, 10);
      const { error } = await supabase.from('options_weekly_scores').upsert(
        {
          user_id: user.id,
          week_ending: weekEnding,
          score: dashboard.weekly.score,
          prior_score: dashboard.weekly.prior_score,
          wow_delta: dashboard.weekly.wow_delta,
          direction: dashboard.weekly.direction,
          components: dashboard.weekly.components,
          drivers: dashboard.weekly.drivers,
          narrative: dashboard.weekly.narrative,
        },
        { onConflict: 'user_id,week_ending' }
      );
      if (error) throw error;
      const next = await loadOptionsDashboard(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...next });
    }

    if (action === 'save_assessment') {
      const dashboard = await loadOptionsDashboard(user.id);
      const days = dashboard.pilot.days_elapsed;
      const kind = days >= 90 ? 'day_90' : days >= 60 ? 'month_2' : days >= 28 ? 'month_1' : 'adhoc';
      const { error } = await supabase.from('options_assessments').upsert(
        {
          user_id: user.id,
          kind,
          as_of: new Date().toISOString().slice(0, 10),
          verdict: dashboard.assessment.verdict,
          evidence_confidence: dashboard.assessment.evidence_confidence,
          score: dashboard.weekly.score,
          blockers: dashboard.assessment.blockers,
          recommendations: dashboard.assessment.recommendations,
          body: {
            evidence: dashboard.evidence,
            verdict_now: dashboard.verdict_now,
          },
        },
        { onConflict: 'user_id,kind,as_of' }
      );
      if (error) throw error;
      const next = await loadOptionsDashboard(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...next });
    }

    if (action === 'postmortem') {
      const lesson = (body.lesson || '').trim();
      if (!lesson) throw ApiError.badRequest('lesson required.');
      const { error } = await supabase.from('options_postmortems').insert({
        user_id: user.id,
        candidate_id: body.candidate_id || null,
        lesson,
        outcome: 'review',
      });
      if (error) throw error;
      const next = await loadOptionsDashboard(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...next });
    }

    throw ApiError.badRequest('Unknown action. Use scan | save_weekly | save_assessment | postmortem.');
  } catch (error) {
    return toErrorResponse(error, 'lab-playground-post');
  }
}
