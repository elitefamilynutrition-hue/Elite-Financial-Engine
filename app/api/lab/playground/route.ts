import { NextResponse } from 'next/server';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import {
  createProposal,
  loadPaperSnapshot,
  resetPaperPortfolio,
  resolveProposal,
} from '@/lib/lab/paper-portfolio';
import { collectLabSignals } from '@/lib/lab/signals';
import { buildPaperProposal } from '@/lib/lab/propose';
import { buildReadOnlySuggestions } from '@/lib/lab/read-only-suggestions';
import { getServiceSupabase } from '@/lib/supabase-admin';
import type { ProposalLeg } from '@/lib/lab/paper-rules';

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

/** Snapshot: portfolio, positions, proposals, digests, read-only suggestions. */
export async function GET() {
  try {
    const user = await gate();
    const snapshot = await loadPaperSnapshot(user.id);
    const suggestions = await buildReadOnlySuggestions(user.id);
    const signals = await collectLabSignals(user.id);
    return NextResponse.json({
      status: 'SUCCESS',
      disclaimer:
        'Lab paper playground only. Not investment advice. No live broker execution. Fidelity/Plaid hints are read-only.',
      snapshot,
      suggestions,
      signals: signals.slice(0, 15),
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-playground-get');
  }
}

/**
 * Actions:
 * - reset
 * - propose (optional legs; else engine builds)
 * - approve | reject { proposal_id }
 * - digest
 * - signal { source, symbol?, headline, url? }
 */
export async function POST(request: Request) {
  try {
    const user = await gate();
    const limited = checkRateLimit(`lab-playground:${user.id}`, 30, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const body = await readJsonBody<{
      action?: string;
      proposal_id?: string;
      thesis?: string;
      risk_notes?: string;
      legs?: ProposalLeg[];
      source?: 'form4' | 'news' | 'manual';
      symbol?: string;
      headline?: string;
      url?: string;
      kind?: 'daily' | 'weekly' | 'manual';
    }>(request);

    const action = body.action || '';

    if (action === 'reset') {
      const portfolio = await resetPaperPortfolio(user.id);
      const snapshot = await loadPaperSnapshot(user.id);
      return NextResponse.json({ status: 'SUCCESS', portfolio, snapshot });
    }

    if (action === 'propose') {
      const snapshot = await loadPaperSnapshot(user.id);
      const signals = await collectLabSignals(user.id);
      let thesis = body.thesis || '';
      let risk_notes = body.risk_notes || '';
      let legs = body.legs;
      let engine = 'manual';

      if (!legs || legs.length === 0) {
        const built = await buildPaperProposal({
          cash: snapshot.portfolio.cash,
          equity: snapshot.equity,
          positions: snapshot.positions.map((p) => ({
            symbol: p.symbol,
            market_value: p.market_value,
          })),
          signals,
        });
        thesis = built.thesis;
        risk_notes = built.risk_notes;
        legs = built.legs;
        engine = built.engine;
      }

      if (!legs.length) {
        throw ApiError.badRequest(thesis || 'No legs to propose.');
      }

      const proposal = await createProposal(user.id, {
        thesis,
        risk_notes,
        legs,
        signals,
      });
      return NextResponse.json({ status: 'SUCCESS', engine, proposal });
    }

    if (action === 'approve' || action === 'reject') {
      if (!body.proposal_id) throw ApiError.badRequest('proposal_id required.');
      const result = await resolveProposal(
        user.id,
        body.proposal_id,
        action === 'approve' ? 'approve' : 'reject'
      );
      const snapshot = await loadPaperSnapshot(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...result, snapshot });
    }

    if (action === 'digest') {
      const snapshot = await loadPaperSnapshot(user.id);
      const kind = body.kind || 'weekly';
      const bodyText = [
        `Paper playground ${kind} digest`,
        `Status: ${snapshot.portfolio.status}`,
        `Cash: $${snapshot.portfolio.cash.toFixed(2)}`,
        `Equity: $${snapshot.equity.toFixed(2)}`,
        `Positions: ${snapshot.positions.map((p) => `${p.symbol} $${p.market_value.toFixed(2)}`).join(', ') || 'none'}`,
        `Vs start: $${(snapshot.equity - snapshot.portfolio.starting_cash).toFixed(2)}`,
        snapshot.portfolio.stop_reason ? `Stop: ${snapshot.portfolio.stop_reason}` : '',
        'Not advice. Paper marks only.',
      ]
        .filter(Boolean)
        .join('\n');

      const supabase = getServiceSupabase();
      const { data: digest, error } = await supabase
        .from('lab_paper_digests')
        .insert({
          portfolio_id: snapshot.portfolio.id,
          user_id: user.id,
          kind,
          body: bodyText,
          equity: snapshot.equity,
        })
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ status: 'SUCCESS', digest });
    }

    if (action === 'signal') {
      if (!body.headline?.trim()) throw ApiError.badRequest('headline required.');
      const supabase = getServiceSupabase();
      const { data, error } = await supabase
        .from('lab_signal_inputs')
        .insert({
          user_id: user.id,
          source: body.source || 'manual',
          symbol: body.symbol || null,
          headline: body.headline.trim(),
          url: body.url || null,
        })
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ status: 'SUCCESS', signal: data });
    }

    throw ApiError.badRequest(
      'Unknown action. Use reset | propose | approve | reject | digest | signal.'
    );
  } catch (error) {
    return toErrorResponse(error, 'lab-playground-post');
  }
}
