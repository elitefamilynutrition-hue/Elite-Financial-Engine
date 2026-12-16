import { NextResponse } from 'next/server';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { GOD_MODE_LENSES, OPTIONS_CURRICULUM, getLens } from '@/lib/lab/god-mode-principles';
import {
  allocationGaps,
  enrichTopHoldingsWithQuotes,
  loadHoldingsBook,
  loadOrDefaultPolicy,
} from '@/lib/lab/god-mode-portfolio';
import { buildGodModeBrief } from '@/lib/lab/god-mode-brief';
import { getFinnhubNews, getFinnhubQuotes, marketSnapshotSymbols } from '@/lib/lab/finnhub';

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

/** Snapshot: holdings, policy gaps, radar quotes/news, forecasts, curriculum. */
export async function GET() {
  try {
    const user = await gate();
    const book = await loadHoldingsBook(user.id);
    const policy = await loadOrDefaultPolicy(user.id);
    const gaps = allocationGaps(book.weights, policy);
    const radarSymbols = marketSnapshotSymbols();
    const radarQuotes = await getFinnhubQuotes(radarSymbols);
    const news = await getFinnhubNews(undefined, 10);
    const enriched = await enrichTopHoldingsWithQuotes(book.holdings, 10);

    const supabase = getServiceSupabase();
    const { data: forecasts } = await supabase
      .from('god_mode_forecasts')
      .select(
        'id, symbol, horizon, direction, thesis, catalysts, risks, invalidation, confidence, lens, status, grade, grade_notes, graded_at, created_at'
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(40);

    const { data: briefs } = await supabase
      .from('god_mode_briefs')
      .select('id, lens, focus_symbol, engine, payload, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5);

    return NextResponse.json({
      status: 'SUCCESS',
      lab_charter:
        'Personal Lab GOD MODE — market tutor + scored forecasts. No broker execution. Finnhub-only quotes/news (no paid options chain).',
      lenses: GOD_MODE_LENSES,
      options_curriculum: OPTIONS_CURRICULUM,
      finnhub_configured: Boolean(process.env.FINNHUB_API_KEY?.trim()),
      gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      portfolio: {
        total_value: book.total_value,
        holdings_count: book.holdings.length,
        weights: book.weights,
        by_bucket: book.by_bucket,
        holdings: book.holdings.slice(0, 40),
        enriched,
      },
      policy,
      gaps,
      radar: { quotes: radarQuotes, news },
      forecasts: forecasts || [],
      recent_briefs: briefs || [],
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-get');
  }
}

type GodModeBody = {
  action?: string;
  lens?: string;
  focus_symbol?: string | null;
  forecast_id?: string;
  grade?: 'hit' | 'miss' | 'partial' | 'skipped';
  grade_notes?: string;
  policy?: {
    label?: string;
    equity_pct?: number;
    bonds_pct?: number;
    cash_pct?: number;
    other_pct?: number;
    notes?: string;
  };
};

/**
 * Actions: generate_brief | grade_forecast | save_policy
 */
export async function POST(request: Request) {
  try {
    const user = await gate();
    const limited = checkRateLimit(`lab-god-mode:${user.id}`, 20, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const body = await readJsonBody<GodModeBody>(request);
    const action = body.action || 'generate_brief';
    const supabase = getServiceSupabase();

    if (action === 'save_policy') {
      const p = body.policy || {};
      const row = {
        user_id: user.id,
        label: String(p.label || 'Lab policy'),
        equity_pct: Number(p.equity_pct ?? 60),
        bonds_pct: Number(p.bonds_pct ?? 30),
        cash_pct: Number(p.cash_pct ?? 5),
        other_pct: Number(p.other_pct ?? 5),
        notes: String(p.notes || ''),
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('god_mode_policy').upsert(row, {
        onConflict: 'user_id',
      });
      if (error) throw error;
      return NextResponse.json({ status: 'SUCCESS', policy: row });
    }

    if (action === 'grade_forecast') {
      const id = (body.forecast_id || '').trim();
      const grade = body.grade;
      if (!id || !grade) throw ApiError.badRequest('forecast_id and grade required.');
      if (!['hit', 'miss', 'partial', 'skipped'].includes(grade)) {
        throw ApiError.badRequest('Invalid grade.');
      }
      const { data, error } = await supabase
        .from('god_mode_forecasts')
        .update({
          status: 'graded',
          grade,
          grade_notes: body.grade_notes || null,
          graded_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('user_id', user.id)
        .select('id, grade, status')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw ApiError.notFound('Forecast not found.');
      return NextResponse.json({ status: 'SUCCESS', forecast: data });
    }

    if (action !== 'generate_brief') {
      throw ApiError.badRequest('Unknown action.');
    }

    const lens = getLens(body.lens);
    const book = await loadHoldingsBook(user.id);
    const policy = await loadOrDefaultPolicy(user.id);
    const gaps = allocationGaps(book.weights, policy);
    const symbols = [
      ...marketSnapshotSymbols(),
      ...book.holdings.map((h) => h.symbol || '').filter(Boolean).slice(0, 10),
      body.focus_symbol || '',
    ].filter(Boolean) as string[];
    const quotes = await getFinnhubQuotes(symbols);
    const news = await getFinnhubNews(body.focus_symbol || undefined, 10);

    const { data: prior } = await supabase
      .from('god_mode_forecasts')
      .select('symbol, grade, thesis')
      .eq('user_id', user.id)
      .eq('status', 'graded')
      .order('graded_at', { ascending: false })
      .limit(12);

    const brief = await buildGodModeBrief({
      lensId: lens.id,
      focusSymbol: body.focus_symbol,
      holdings: book.holdings,
      weights: book.weights,
      policy,
      gaps,
      quotes,
      news,
      priorForecastHits: (prior || []).map((p) => ({
        symbol: String(p.symbol),
        grade: String(p.grade || ''),
        thesis: String(p.thesis || ''),
      })),
    });

    const { data: briefRow, error: briefErr } = await supabase
      .from('god_mode_briefs')
      .insert({
        user_id: user.id,
        lens: lens.id,
        focus_symbol: body.focus_symbol || null,
        engine: brief.engine,
        payload: brief,
      })
      .select('id, created_at')
      .single();
    if (briefErr) throw briefErr;

    const forecastRows = brief.forecasts.map((f) => ({
      user_id: user.id,
      brief_id: briefRow.id,
      symbol: f.symbol,
      horizon: f.horizon,
      direction: f.direction,
      thesis: f.thesis,
      catalysts: f.catalysts,
      risks: f.risks,
      invalidation: f.invalidation,
      confidence: f.confidence,
      lens: lens.id,
      status: 'open',
    }));

    let insertedForecasts: unknown[] = [];
    if (forecastRows.length > 0) {
      const { data: fData, error: fErr } = await supabase
        .from('god_mode_forecasts')
        .insert(forecastRows)
        .select(
          'id, symbol, horizon, direction, thesis, catalysts, risks, invalidation, confidence, lens, status, created_at'
        );
      if (fErr) throw fErr;
      insertedForecasts = fData || [];
    }

    return NextResponse.json({
      status: 'SUCCESS',
      brief_id: briefRow.id,
      brief,
      forecasts: insertedForecasts,
      lens,
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-post');
  }
}
