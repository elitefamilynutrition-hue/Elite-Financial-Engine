import { getServiceSupabase } from '@/lib/supabase-admin';
import {
  OPTIONS_CONTEXT,
  OPTIONS_EXPERIMENT_ID,
  OPTIONS_TOP_PER_SYMBOL_DAY,
  OPTIONS_UNIVERSE,
  previousNySession,
} from '@/lib/lab/options/config';
import { classifySnapshot, fetchDoltHubChain } from '@/lib/lab/options/dolthub';
import { atmSpotProxy, enumerateDebitSpreads } from '@/lib/lab/options/spreads';
import { evaluateAllSleeves } from '@/lib/lab/options/sleeves';
import { ensurePilot } from '@/lib/lab/options/ledger';

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i;
      i += 1;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

export async function runShadowScan(userId: string, targetDate?: string) {
  await ensurePilot(userId);
  const supabase = getServiceSupabase();
  const date = targetDate || previousNySession();
  const started = new Date().toISOString();
  const symbols = [...OPTIONS_UNIVERSE, ...OPTIONS_CONTEXT];

  const { data: run } = await supabase
    .from('options_run_log')
    .insert({
      user_id: userId,
      job_name: 'scan',
      target_date: date,
      started_at: started,
    })
    .select('id')
    .single();

  const results = await mapPool(symbols, 3, async (symbol) => {
    const fetched = await fetchDoltHubChain(symbol, date);
    const status = classifySnapshot({
      symbol,
      targetDate: date,
      quotes: fetched.quotes,
      error: fetched.error,
    });
    const proxy = atmSpotProxy(fetched.quotes);
    const { data: snap } = await supabase
      .from('options_market_snapshots')
      .upsert(
        {
          user_id: userId,
          symbol,
          target_date: date,
          snapshot_date: status === 'current' ? date : null,
          status,
          source: 'dolthub_eod',
          fetched_at: new Date().toISOString(),
          attempts: fetched.attempts,
          errors: fetched.error,
          quote_quality: fetched.quotes.length ? 'eod_two_sided_filtered_later' : 'none',
          delay_note: 'DoltHub EOD community dataset; not a licensed live feed',
          spot_proxy: proxy.spot,
          spot_proxy_method: proxy.method,
          contract_count: fetched.quotes.length,
          chain: fetched.quotes.slice(0, 400),
        },
        { onConflict: 'user_id,symbol,target_date' }
      )
      .select('id')
      .single();
    return { symbol, status, quotes: fetched.quotes, snapshotId: snap?.id || null, error: fetched.error };
  });

  let observations = 0;
  const current: string[] = [];
  const stale: string[] = [];
  const missing: string[] = [];

  for (const row of results) {
    if (row.status === 'current') current.push(row.symbol);
    else if (row.status === 'stale') stale.push(row.symbol);
    else missing.push(row.symbol);

    if (row.status !== 'current') continue;
    if (!(OPTIONS_UNIVERSE as readonly string[]).includes(row.symbol)) continue;

    const ranked = enumerateDebitSpreads(row.quotes, date).slice(0, OPTIONS_TOP_PER_SYMBOL_DAY);
    for (let rank = 0; rank < ranked.length; rank += 1) {
      const c = ranked[rank];
      const dedupe = `${date}:${row.symbol}:${c.structure}:${c.expiry}:${c.long_strike}:${c.short_strike}`;
      const { data: existing } = await supabase
        .from('options_candidate_observations')
        .select('id')
        .eq('user_id', userId)
        .eq('dedupe_key', dedupe)
        .maybeSingle();
      if (existing?.id) continue;

      const { data: obs, error } = await supabase
        .from('options_candidate_observations')
        .insert({
          user_id: userId,
          snapshot_id: row.snapshotId,
          decision_date: date,
          symbol: row.symbol,
          structure: c.structure,
          expiry: c.expiry,
          dte: c.dte,
          long_strike: c.long_strike,
          short_strike: c.short_strike,
          width: c.width,
          rank: rank + 1,
          is_primary: rank === 0,
          debit_mid: c.debit_mid,
          debit_natural: c.debit_natural,
          entry_friction: c.entry_friction,
          roundtrip_friction: c.roundtrip_friction,
          friction_pct: c.friction_pct,
          friction_bucket: c.friction_bucket,
          planned_risk: c.planned_risk,
          stress_risk: c.stress_risk,
          absolute_risk: c.absolute_risk,
          max_profit: c.max_profit,
          breakeven_move: c.breakeven_move,
          atm_iv: c.atm_iv,
          net_delta: c.net_delta,
          net_gamma: c.net_gamma,
          net_theta: c.net_theta,
          net_vega: c.net_vega,
          score: c.score,
          confidence: c.confidence,
          process_grade: c.process_grade,
          features: { heuristic: 'v0_economics_liquidity_only' },
          provenance: {
            source: 'dolthub_eod',
            spot_proxy_method: 'atm_strike_proxy',
            target_date: date,
          },
          label_status: 'pending',
          dedupe_key: dedupe,
        })
        .select('id')
        .single();
      if (error || !obs) continue;
      observations += 1;

      const evals = evaluateAllSleeves({
        debit_natural: c.debit_natural,
        planned_risk: c.planned_risk,
        stress_risk: c.stress_risk,
        friction_pct: c.friction_pct,
      });
      await supabase.from('options_sleeve_evaluations').upsert(
        evals.map((ev) => ({
          user_id: userId,
          candidate_id: obs.id,
          sleeve_id: ev.sleeve_id,
          experiment_id: OPTIONS_EXPERIMENT_ID,
          eligible: ev.eligible,
          rejection_reasons: ev.rejection_reasons,
        })),
        { onConflict: 'user_id,candidate_id,sleeve_id,experiment_id' }
      );
      await supabase.from('options_candidate_outcomes').upsert(
        {
          user_id: userId,
          candidate_id: obs.id,
          label_status: 'pending',
        },
        { onConflict: 'user_id,candidate_id' }
      );
    }
  }

  let sleeveOpens = 0;
  if (current.length > 0) {
    const { data: dayObs } = await supabase
      .from('options_candidate_observations')
      .select('id, symbol, is_primary, score, decision_date')
      .eq('user_id', userId)
      .eq('decision_date', date);
    const { data: dayEvals } = await supabase
      .from('options_sleeve_evaluations')
      .select('candidate_id, sleeve_id, eligible')
      .eq('user_id', userId);
    const { data: existingSignals } = await supabase
      .from('options_paper_signals')
      .select('id, sleeve_id, candidate_id')
      .eq('user_id', userId);

    for (const sleeveId of ['5k', '10k', '25k'] as const) {
      const already = (existingSignals || []).some((s) => {
        const obs = (dayObs || []).find((o) => o.id === s.candidate_id);
        return s.sleeve_id === sleeveId && obs?.decision_date === date;
      });
      if (already) continue;
      const eligibleIds = new Set(
        (dayEvals || [])
          .filter((e) => e.sleeve_id === sleeveId && e.eligible)
          .map((e) => e.candidate_id)
      );
      const pick = [...(dayObs || [])]
        .filter((o) => eligibleIds.has(o.id))
        .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || Number(b.score || 0) - Number(a.score || 0))[0];
      if (!pick) continue;
      const { error } = await supabase.from('options_paper_signals').insert({
        user_id: userId,
        candidate_id: pick.id,
        sleeve_id: sleeveId,
        thesis: `Paper signal only. Next-session natural fill is pending. No broker order.`,
        status: 'signal_pending_fill',
      });
      if (!error) sleeveOpens += 1;
    }
  }

  const exit = current.length === symbols.length ? 0 : 2;
  if (run?.id) {
    await supabase
      .from('options_run_log')
      .update({
        ended_at: new Date().toISOString(),
        symbols_current: current,
        symbols_stale: stale,
        symbols_missing: missing,
        observations_recorded: observations,
        sleeve_opens: sleeveOpens,
        exit_code: exit,
        notes:
          exit === 0
            ? 'All symbols current. Eligible sleeves may record a pending paper signal. Fills stay pending until next-session quotes exist.'
            : 'Partial/stale/missing data. Incomplete sessions are not no-trade days.',
      })
      .eq('id', run.id);
  }

  return {
    target_date: date,
    exit_code: exit,
    current,
    stale,
    missing,
    observations_recorded: observations,
    sleeve_opens: sleeveOpens,
  };
}
