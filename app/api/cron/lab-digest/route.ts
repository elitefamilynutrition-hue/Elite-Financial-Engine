import { NextResponse } from 'next/server';
import { requireCronSecret } from '@/lib/auth/require-cron-secret';
import { toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { loadPaperSnapshot } from '@/lib/lab/paper-portfolio';

/**
 * Weekly-ish Lab paper digests for active playgrounds.
 * Auth: same CRON_SECRET as nightly. Schedule optional in vercel.json.
 */
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  try {
    requireCronSecret(request);
    const supabase = getServiceSupabase();
    const { data: portfolios, error } = await supabase
      .from('lab_paper_portfolios')
      .select('id, user_id')
      .eq('status', 'active');

    if (error) throw error;

    const written: string[] = [];
    for (const p of portfolios || []) {
      const snap = await loadPaperSnapshot(p.user_id);
      const body = [
        'Automated Lab weekly paper digest',
        `Equity $${snap.equity.toFixed(2)} | Cash $${snap.portfolio.cash.toFixed(2)}`,
        `Positions: ${snap.positions.map((x) => x.symbol).join(', ') || 'none'}`,
        'Not advice. Paper only.',
      ].join('\n');

      const { error: insErr } = await supabase.from('lab_paper_digests').insert({
        portfolio_id: p.id,
        user_id: p.user_id,
        kind: 'weekly',
        body,
        equity: snap.equity,
      });
      if (!insErr) written.push(p.id);
    }

    return NextResponse.json({ status: 'SUCCESS', digests_written: written.length });
  } catch (error) {
    return toErrorResponse(error, 'cron-lab-digest');
  }
}
