import { getServiceSupabase } from '@/lib/supabase-admin';
import {
  OPTIONS_EXPERIMENT_ID,
  OPTIONS_PILOT_END,
  OPTIONS_PILOT_START,
  OPTIONS_SLEEVES,
} from '@/lib/lab/options/config';
import { LEGACY_NVDA_OBSERVATIONS } from '@/lib/lab/options/legacy-seed';
import { evaluateAllSleeves } from '@/lib/lab/options/sleeves';
import { computeLearningScore, weekOverWeek, type ScoreInputs } from '@/lib/lab/options/score';
import { assessGoLive } from '@/lib/lab/options/verdict';
import { OPTIONS_GLOSSARY } from '@/lib/lab/options/glossary';
import { OPTIONS_HYPOTHESES } from '@/lib/lab/options/hypotheses';

function daysBetween(from: string, to: string) {
  return Math.max(
    0,
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
  );
}

export async function ensurePilot(userId: string) {
  const supabase = getServiceSupabase();
  await supabase.from('options_pilot').upsert(
    {
      user_id: userId,
      started_on: OPTIONS_PILOT_START,
      ends_on: OPTIONS_PILOT_END,
      experiment_id: OPTIONS_EXPERIMENT_ID,
    },
    { onConflict: 'user_id' }
  );
  for (const sleeve of OPTIONS_SLEEVES) {
    await supabase.from('options_sleeve_state').upsert(
      {
        user_id: userId,
        sleeve_id: sleeve.id,
        capital: sleeve.capital,
        hypothetical_cash: sleeve.capital,
        realized_pnl: 0,
        open_positions: 0,
      },
      { onConflict: 'user_id,sleeve_id' }
    );
  }
}

export async function seedLegacyIfEmpty(userId: string) {
  const supabase = getServiceSupabase();
  const { count } = await supabase
    .from('options_candidate_observations')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if ((count || 0) > 0) return;

  for (const row of LEGACY_NVDA_OBSERVATIONS) {
    const dedupe = `legacy:${row.decision_date}:${row.symbol}:${row.rank}:${row.debit_natural}`;
    const { data: obs, error } = await supabase
      .from('options_candidate_observations')
      .insert({
        user_id: userId,
        decision_date: row.decision_date,
        symbol: row.symbol,
        structure: row.structure,
        rank: row.rank,
        is_primary: row.is_primary,
        debit_natural: row.debit_natural,
        planned_risk: row.planned_risk,
        stress_risk: row.stress_risk,
        absolute_risk: row.absolute_risk,
        friction_pct: row.friction_pct,
        friction_bucket: row.friction_bucket,
        process_grade: 'C',
        label_status: 'pending',
        legacy: true,
        dedupe_key: dedupe,
        features: { skip_legacy: row.skip },
        provenance: { source: 'legacy_shadow_ledger_2026-12-29' },
      })
      .select('id')
      .single();
    if (error || !obs) continue;

    const evals = evaluateAllSleeves({
      debit_natural: row.debit_natural,
      planned_risk: row.planned_risk,
      stress_risk: row.stress_risk,
      friction_pct: row.friction_pct,
    });
    await supabase.from('options_sleeve_evaluations').insert(
      evals.map((ev) => ({
        user_id: userId,
        candidate_id: obs.id,
        sleeve_id: ev.sleeve_id,
        experiment_id: OPTIONS_EXPERIMENT_ID,
        eligible: ev.eligible,
        rejection_reasons: ev.rejection_reasons,
      }))
    );
    await supabase.from('options_candidate_outcomes').insert({
      user_id: userId,
      candidate_id: obs.id,
      label_status: 'pending',
    });
  }
}

export async function loadOptionsDashboard(userId: string) {
  await ensurePilot(userId);
  await seedLegacyIfEmpty(userId);
  const supabase = getServiceSupabase();

  const [
    pilotRes,
    snapRes,
    obsRes,
    evalRes,
    outRes,
    sleeveRes,
    weeklyRes,
    assessRes,
    runRes,
    postRes,
    signalRes,
  ] = await Promise.all([
    supabase.from('options_pilot').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('options_market_snapshots')
      .select(
        'id, symbol, target_date, snapshot_date, status, attempts, errors, spot_proxy, spot_proxy_method, contract_count, fetched_at'
      )
      .eq('user_id', userId)
      .order('target_date', { ascending: false })
      .limit(40),
    supabase
      .from('options_candidate_observations')
      .select('*')
      .eq('user_id', userId)
      .order('decision_date', { ascending: false })
      .limit(200),
    supabase.from('options_sleeve_evaluations').select('*').eq('user_id', userId),
    supabase.from('options_candidate_outcomes').select('*').eq('user_id', userId),
    supabase.from('options_sleeve_state').select('*').eq('user_id', userId),
    supabase
      .from('options_weekly_scores')
      .select('*')
      .eq('user_id', userId)
      .order('week_ending', { ascending: false })
      .limit(12),
    supabase
      .from('options_assessments')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(8),
    supabase
      .from('options_run_log')
      .select('*')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .limit(12),
    supabase
      .from('options_postmortems')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.from('options_paper_signals').select('*').eq('user_id', userId),
  ]);

  const observations = obsRes.data || [];
  const outcomes = outRes.data || [];
  const evaluations = evalRes.data || [];
  const snapshots = snapRes.data || [];
  const today = new Date().toISOString().slice(0, 10);
  const started = String(pilotRes.data?.started_on || OPTIONS_PILOT_START);
  const daysElapsed = daysBetween(started, today);
  const primaryCases = observations.filter((o) => o.is_primary).length;
  const labeled = outcomes.filter((o) => o.label_status === 'labeled');
  const pending = outcomes.filter((o) => o.label_status === 'pending' || !o.label_status);
  const labeledPrimary = observations.filter((o) => {
    if (!o.is_primary) return false;
    return labeled.some((l) => l.candidate_id === o.id);
  }).length;
  const symbolsWithLabels = new Set(
    observations
      .filter((o) => labeled.some((l) => l.candidate_id === o.id))
      .map((o) => o.symbol)
  ).size;
  const labeledPnls = labeled
    .map((o) => (o.exit_pnl == null ? null : Number(o.exit_pnl)))
    .filter((n): n is number => n != null);
  const naturalExpectancy =
    labeledPnls.length > 0 ? labeledPnls.reduce((a, b) => a + b, 0) / labeledPnls.length : null;
  const currentSnapshots = snapshots.filter((s) => s.status === 'current').length;
  const staleOrMissing = snapshots.filter((s) => s.status !== 'current').length;
  const missingDataDays = new Set(
    snapshots.filter((s) => s.status === 'missing' || s.status === 'stale').map((s) => s.target_date)
  ).size;

  const scoreInputs: ScoreInputs = {
    snapshotCount: snapshots.length,
    currentSnapshots,
    staleOrMissingSnapshots: staleOrMissing,
    observationCount: observations.length,
    primaryCases,
    labeledCount: labeled.length,
    pendingCount: pending.length,
    postmortemCount: (postRes.data || []).length,
    skipCount: evaluations.filter((e) => !e.eligible).length,
    missingDataDays,
    calendarVerified: Boolean(pilotRes.data?.calendar_verified),
    closedPaperTrades: 0,
    processOverrides: 0,
  };
  const weekly = computeLearningScore(scoreInputs);
  const todayKey = today;
  const priorRow = (weeklyRes.data || []).find((row) => String(row.week_ending) !== todayKey);
  const prior = priorRow ? Number(priorRow.score) : null;
  const wow = weekOverWeek(weekly, prior);
  const assessment = assessGoLive({
    daysElapsed,
    primaryCases,
    labeledPrimary,
    labelCoverage: observations.length ? labeled.length / observations.length : 0,
    symbolsWithLabels,
    naturalExpectancy,
    missingDataDays,
    calendarVerified: Boolean(pilotRes.data?.calendar_verified),
    staleCountedAsNoTrade: false,
    confidenceCalibrated: false,
  });

  const sleeveSummary = OPTIONS_SLEEVES.map((rules) => {
    const evals = evaluations.filter((e) => e.sleeve_id === rules.id);
    const eligible = evals.filter((e) => e.eligible).length;
    const reasons = new Map<string, number>();
    for (const ev of evals) {
      for (const reason of ev.rejection_reasons || []) {
        reasons.set(reason, (reasons.get(reason) || 0) + 1);
      }
    }
    const state = (sleeveRes.data || []).find((s) => s.sleeve_id === rules.id);
    return {
      ...rules,
      evaluated: evals.length,
      eligible,
      primary_eligible: observations.filter(
        (o) =>
          o.is_primary &&
          evals.some((e) => e.candidate_id === o.id && e.eligible)
      ).length,
      signals: (signalRes.data || []).filter((s) => s.sleeve_id === rules.id).length,
      cash: Number(state?.hypothetical_cash ?? rules.capital),
      realized_pnl: Number(state?.realized_pnl ?? 0),
      skip_reasons_top: [...reasons.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([reason, n]) => ({ reason, n })),
    };
  });

  return {
    disclaimer:
      'Hypothetical options shadow lab. No broker, no live orders, no proven edge. Paper PnL does not move the weekly learning score.',
    verdict_now: 'no proven edge',
    pilot: {
      started_on: started,
      ends_on: String(pilotRes.data?.ends_on || OPTIONS_PILOT_END),
      days_elapsed: daysElapsed,
      days_total: 90,
      experiment_id: OPTIONS_EXPERIMENT_ID,
      calendar_verified: Boolean(pilotRes.data?.calendar_verified),
    },
    evidence: {
      observations: observations.length,
      primary_cases: primaryCases,
      labeled: labeled.length,
      pending: pending.length,
      label_coverage: observations.length ? labeled.length / observations.length : 0,
      signals: (signalRes.data || []).length,
      closed_trades: 0,
      realized_pnl: 0,
    },
    weekly: { ...weekly, ...wow },
    assessment,
    snapshots,
    observations,
    evaluations,
    outcomes,
    sleeves: sleeveSummary,
    weekly_history: weeklyRes.data || [],
    assessments: assessRes.data || [],
    runs: runRes.data || [],
    postmortems: postRes.data || [],
    hypotheses: OPTIONS_HYPOTHESES,
    glossary: OPTIONS_GLOSSARY,
    replay_note:
      'Replay pilot: 272 overlapping candidates, 26 primary cases, 29.4% label coverage. Guardrail-pass n=4 expectancy -$24.05. Friction control reduced damage; it did not create profit.',
  };
}
