'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Dashboard = {
  disclaimer: string;
  verdict_now: string;
  pilot: {
    started_on: string;
    ends_on: string;
    days_elapsed: number;
    days_total: number;
    experiment_id: string;
    calendar_verified: boolean;
  };
  evidence: {
    observations: number;
    primary_cases: number;
    labeled: number;
    pending: number;
    label_coverage: number;
    signals: number;
    closed_trades: number;
    realized_pnl: number;
  };
  weekly: {
    score: number;
    prior_score: number | null;
    wow_delta: number | null;
    direction: string;
    drivers: string[];
    narrative: string;
    components: { id: string; label: string; score: number; max: number; note: string }[];
  };
  assessment: {
    verdict: string;
    evidence_confidence: number;
    blockers: string[];
    recommendations: string[];
  };
  snapshots: {
    symbol: string;
    target_date: string;
    status: string;
    errors: string | null;
    spot_proxy_method: string | null;
  }[];
  observations: Record<string, unknown>[];
  evaluations: { candidate_id: string; sleeve_id: string; eligible: boolean; rejection_reasons: string[] }[];
  sleeves: {
    id: string;
    capital: number;
    evaluated: number;
    eligible: number;
    primary_eligible: number;
    signals: number;
    cash: number;
    realized_pnl: number;
    skip_reasons_top: { reason: string; n: number }[];
  }[];
  hypotheses: { id: string; title: string; status: string }[];
  glossary: {
    id: string;
    term: string;
    what: string;
    meaning: string;
    how: string;
    why: string;
    logic: string;
    where: string;
  }[];
  replay_note: string;
  postmortems: { id: string; lesson: string; created_at: string }[];
};

export default function LabPlaygroundPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'desk' | 'glossary'>('desk');
  const [openTerm, setOpenTerm] = useState<string | null>('iv');
  const [lesson, setLesson] = useState('');
  const [primaryOnly, setPrimaryOnly] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch('/api/lab/playground');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || `Load failed (${res.status})`);
      return;
    }
    setData(json as Dashboard);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch('/api/lab/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `${action} failed`);
      setData(json as Dashboard);
      setMsg(
        action === 'scan'
          ? `Scan ${json.scan?.target_date}: exit ${json.scan?.exit_code}, ${json.scan?.observations_recorded ?? 0} new observations.`
          : `${action} saved.`
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const observations = useMemo(() => {
    const rows = data?.observations || [];
    return primaryOnly ? rows.filter((r) => r.is_primary) : rows;
  }, [data, primaryOnly]);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · Playground</p>
        <h1 className="text-2xl font-bold text-white">90-day options shadow pilot</h1>
        <p className="text-sm text-amber-200/90 border border-amber-900/50 bg-amber-950/30 rounded-lg p-3 leading-relaxed">
          {data?.disclaimer ||
            'Hypothetical only. No live broker. No proven edge. Apply migration 20261229220000_god_mode_accounts_and_options_shadow.sql first.'}
        </p>
      </div>

      {error && (
        <p className="text-sm text-rose-400" role="alert">
          {error}
        </p>
      )}
      {msg && <p className="text-sm text-emerald-400">{msg}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('desk')}
          className={`text-sm px-3 py-1.5 rounded-lg border ${tab === 'desk' ? 'border-indigo-400 text-white' : 'border-zinc-700 text-zinc-400'}`}
        >
          Evidence desk
        </button>
        <button
          type="button"
          onClick={() => setTab('glossary')}
          className={`text-sm px-3 py-1.5 rounded-lg border ${tab === 'glossary' ? 'border-indigo-400 text-white' : 'border-zinc-700 text-zinc-400'}`}
        >
          Key / definitions
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run('scan')}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold py-1.5 px-3 rounded-lg text-sm"
        >
          {busy ? 'Working…' : 'Scan previous session'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run('save_weekly')}
          className="border border-zinc-700 text-zinc-200 text-sm px-3 py-1.5 rounded-lg"
        >
          Save weekly score
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run('save_assessment')}
          className="border border-zinc-700 text-zinc-200 text-sm px-3 py-1.5 rounded-lg"
        >
          Save monthly / 90-day verdict
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void load()}
          className="border border-zinc-700 text-zinc-200 text-sm px-3 py-1.5 rounded-lg"
        >
          Refresh
        </button>
      </div>

      {tab === 'glossary' ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Key</h2>
          {(data?.glossary || []).map((term) => (
            <article key={term.id} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
              <button
                type="button"
                onClick={() => setOpenTerm(openTerm === term.id ? null : term.id)}
                className="text-left w-full"
              >
                <h3 className="text-sm font-semibold text-indigo-300">{term.term}</h3>
                <p className="text-xs text-zinc-400">{term.what}</p>
              </button>
              {openTerm === term.id && (
                <dl className="grid gap-2 text-xs text-zinc-300">
                  <div>
                    <dt className="uppercase tracking-wider text-zinc-500">Meaning here</dt>
                    <dd>{term.meaning}</dd>
                  </div>
                  <div>
                    <dt className="uppercase tracking-wider text-zinc-500">How we get it</dt>
                    <dd>{term.how}</dd>
                  </div>
                  <div>
                    <dt className="uppercase tracking-wider text-zinc-500">Why it matters</dt>
                    <dd>{term.why}</dd>
                  </div>
                  <div>
                    <dt className="uppercase tracking-wider text-zinc-500">Logic</dt>
                    <dd>{term.logic}</dd>
                  </div>
                  <div>
                    <dt className="uppercase tracking-wider text-zinc-500">Where it shows up</dt>
                    <dd>{term.where}</dd>
                  </div>
                </dl>
              )}
            </article>
          ))}
        </section>
      ) : (
        <>
          <section className="grid gap-3 md:grid-cols-4">
            <Stat label="Verdict" value={data?.verdict_now || 'no proven edge'} />
            <Stat
              label="Pilot day"
              value={`${data?.pilot.days_elapsed ?? 0} / ${data?.pilot.days_total ?? 90}`}
            />
            <Stat
              label="Learning score"
              value={data ? data.weekly.score.toFixed(1) : '—'}
              hint={data?.weekly.direction}
            />
            <Stat
              label="Go / No-Go"
              value={(data?.assessment.verdict || 'no_go').replaceAll('_', ' ')}
              hint={`evidence ${data?.assessment.evidence_confidence ?? 0}%`}
            />
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
            <h2 className="text-sm font-semibold text-white">Evidence</h2>
            <p className="text-xs text-zinc-400">
              Observations {data?.evidence.observations ?? 0} · primary cases {data?.evidence.primary_cases ?? 0} ·
              labeled {data?.evidence.labeled ?? 0} · pending {data?.evidence.pending ?? 0} · coverage{' '}
              {((data?.evidence.label_coverage || 0) * 100).toFixed(0)}% · signals {data?.evidence.signals ?? 0} ·
              paper PnL ${Number(data?.evidence.realized_pnl || 0).toFixed(0)}
            </p>
            <p className="text-xs text-amber-200/80">
              Tiny sample. Do not treat candidate counts as independent trades. QQQ is unsupported; XLK is a proxy, not
              QQQ. Event calendar {data?.pilot.calendar_verified ? 'verified' : 'unverified'}.
            </p>
            <p className="text-xs text-zinc-500">{data?.replay_note}</p>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">Weekly score and why it moved</h2>
            <p className="text-sm text-zinc-200">{data?.weekly.narrative}</p>
            <ul className="text-xs text-zinc-400 space-y-1">
              {(data?.weekly.drivers || []).map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            <div className="grid gap-2 md:grid-cols-2">
              {(data?.weekly.components || []).map((c) => (
                <div key={c.id} className="border border-zinc-800 rounded-md p-2">
                  <p className="text-xs text-zinc-200">
                    {c.label}: {c.score}/{c.max}
                  </p>
                  <p className="text-[11px] text-zinc-500">{c.note}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
            <h2 className="text-sm font-semibold text-white">Monthly Go / No-Go</h2>
            <p className="text-sm text-zinc-200">
              {(data?.assessment.verdict || 'no_go').replaceAll('_', ' ')} · evidence confidence{' '}
              {data?.assessment.evidence_confidence ?? 0}% (capped below 95% until gates pass)
            </p>
            <ul className="text-xs text-rose-200/90 space-y-1">
              {(data?.assessment.blockers || []).map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
            <ul className="text-xs text-zinc-400 space-y-1">
              {(data?.assessment.recommendations || []).map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
            <h2 className="text-sm font-semibold text-white">Data freshness</h2>
            {(data?.snapshots || []).length === 0 ? (
              <p className="text-xs text-zinc-500">
                No scans stored yet. Missing data is not a no-trade. Run Scan previous session after applying the
                migration. DoltHub exact-date queries can take about a minute per symbol.
              </p>
            ) : (
              <ul className="text-xs font-mono text-zinc-300 space-y-1">
                {(data?.snapshots || []).map((s) => (
                  <li key={`${s.symbol}-${s.target_date}`}>
                    {s.target_date} {s.symbol} · {s.status}
                    {s.spot_proxy_method ? ` · spot ${s.spot_proxy_method}` : ''}
                    {s.errors ? ` · ${s.errors}` : ''}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-zinc-500">QQQ unsupported. XLK is context only, not QQQ. Open interest and volume are unavailable; liquidity is friction only. Spot is an ATM-strike proxy.</p>
          </section>

          <section className="grid gap-3 md:grid-cols-3">
            {(data?.sleeves || []).map((s) => (
              <div key={s.id} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
                <h3 className="text-sm font-semibold text-white">${s.id} sleeve</h3>
                <p className="text-xs font-mono text-zinc-400">
                  evaluated {s.evaluated} · eligible {s.eligible} · primary eligible {s.primary_eligible}
                </p>
                <p className="text-xs font-mono text-zinc-400">
                  cash ${s.cash.toFixed(0)} · PnL ${s.realized_pnl.toFixed(0)} · signals {s.signals}
                </p>
                <ul className="text-[11px] text-zinc-500 space-y-1">
                  {s.skip_reasons_top.map((r) => (
                    <li key={r.reason}>
                      {r.n}× {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Uncapped observations</h2>
              <label className="text-xs text-zinc-400 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={primaryOnly}
                  onChange={(e) => setPrimaryOnly(e.target.checked)}
                />
                Primary cases only
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-zinc-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-1">Date</th>
                    <th className="py-1">Symbol</th>
                    <th className="py-1">Rank</th>
                    <th className="py-1">Debit</th>
                    <th className="py-1">Friction</th>
                    <th className="py-1">DTE</th>
                    <th className="py-1">IV</th>
                    <th className="py-1">Label</th>
                  </tr>
                </thead>
                <tbody>
                  {observations.map((row) => (
                    <tr key={String(row.id)} className="border-t border-zinc-800 text-zinc-300">
                      <td className="py-1.5 font-mono">{String(row.decision_date)}</td>
                      <td className="py-1.5 font-mono text-indigo-300">
                        {String(row.symbol)}
                        {row.is_primary ? ' · primary' : ''}
                      </td>
                      <td className="py-1.5">{String(row.rank)}</td>
                      <td className="py-1.5 font-mono">${Number(row.debit_natural || 0).toFixed(0)}</td>
                      <td className="py-1.5 font-mono">
                        {row.friction_pct == null ? '—' : `${(Number(row.friction_pct) * 100).toFixed(1)}%`}
                      </td>
                      <td className="py-1.5">{row.dte == null ? '—' : String(row.dte)}</td>
                      <td className="py-1.5">{row.atm_iv == null ? '—' : Number(row.atm_iv).toFixed(2)}</td>
                      <td className="py-1.5">{String(row.label_status || 'pending')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
            <h2 className="text-sm font-semibold text-white">Hypotheses H01–H14 and B01–B10</h2>
            <ul className="grid gap-1 md:grid-cols-2 text-xs text-zinc-400">
              {(data?.hypotheses || []).map((h) => (
                <li key={h.id}>
                  <span className="font-mono text-indigo-300">{h.id}</span> {h.title} · {h.status}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
            <h2 className="text-sm font-semibold text-white">Postmortems</h2>
            <textarea
              value={lesson}
              onChange={(e) => setLesson(e.target.value)}
              placeholder="What did we learn, including from a skip?"
              className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100 min-h-[60px]"
            />
            <button
              type="button"
              disabled={busy || !lesson.trim()}
              onClick={() => {
                void run('postmortem', { lesson });
                setLesson('');
              }}
              className="text-xs border border-zinc-700 text-zinc-200 px-3 py-1.5 rounded-lg"
            >
              Save postmortem
            </button>
            <ul className="text-xs text-zinc-400 space-y-1">
              {(data?.postmortems || []).map((p) => (
                <li key={p.id}>{p.lesson}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
      <p className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</p>
      <p className="text-sm font-semibold text-white mt-1">{value}</p>
      {hint && <p className="text-[11px] text-zinc-500">{hint}</p>}
    </div>
  );
}
