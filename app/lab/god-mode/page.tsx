'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Lens = {
  id: string;
  label: string;
  summary: string;
  checklist: string[];
  options_note: string;
};

type Holding = {
  id: string;
  symbol: string | null;
  name: string | null;
  institution_value: number;
  quantity: number;
  security_type: string | null;
};

type Quote = {
  symbol: string;
  price: number;
  percent_change: number;
  source: string;
};

type Forecast = {
  id: string;
  symbol: string;
  horizon: string;
  direction: string;
  thesis: string;
  catalysts?: string[];
  risks?: string[];
  invalidation?: string;
  confidence?: number;
  lens?: string;
  status: string;
  grade?: string | null;
  grade_notes?: string | null;
  created_at: string;
};

type BriefPayload = {
  market_regime: string;
  portfolio_critique: string;
  principle_lesson: string;
  forecasts: unknown[];
  options_lesson: {
    title: string;
    body: string;
    structure_family: string;
    why_for_thesis: string;
  };
  watchlist: { symbol: string; why: string }[];
  quiz: { prompt: string; good_answer_hint: string };
  engine: string;
};

type Snapshot = {
  lab_charter: string;
  lenses: Lens[];
  options_curriculum: { id: string; title: string; body: string }[];
  finnhub_configured: boolean;
  gemini_configured: boolean;
  portfolio: {
    total_value: number;
    holdings_count: number;
    weights: Record<string, number>;
    holdings: Holding[];
    enriched: { holding: Holding; quote: Quote }[];
  };
  policy: {
    label: string;
    equity_pct: number;
    bonds_pct: number;
    cash_pct: number;
    other_pct: number;
    notes: string;
  };
  gaps: { bucket: string; actual_pct: number; target_pct: number; gap_pct: number }[];
  radar: { quotes: Quote[]; news: { headline: string; source: string; url: string }[] };
  forecasts: Forecast[];
  recent_briefs: { id: string; lens: string; engine: string; created_at: string; payload: BriefPayload }[];
};

export default function GodModeLabPage() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lens, setLens] = useState('balanced');
  const [focus, setFocus] = useState('');
  const [activeBrief, setActiveBrief] = useState<BriefPayload | null>(null);
  const [policyDraft, setPolicyDraft] = useState({
    label: 'Lab 60/40',
    equity_pct: 60,
    bonds_pct: 30,
    cash_pct: 5,
    other_pct: 5,
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/lab/god-mode');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Load failed (${res.status})`);
      setData(json as Snapshot);
      if (json.policy) setPolicyDraft({ ...json.policy });
      if (json.recent_briefs?.[0]?.payload) setActiveBrief(json.recent_briefs[0].payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load GOD MODE');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/lab/god-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Action failed (${res.status})`);
      if (body.action === 'generate_brief' && json.brief) {
        setActiveBrief(json.brief as BriefPayload);
      }
      await load();
      return json;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed');
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <p className="text-sm text-zinc-500">Loading GOD MODE…</p>;
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · GOD MODE</p>
        <h1 className="text-2xl font-bold text-white">Market tutor + forecast ledger</h1>
        <p className="text-sm text-amber-200/90 leading-relaxed max-w-3xl border border-amber-900/50 bg-amber-950/30 rounded-lg p-3">
          {data?.lab_charter ||
            'Personal Lab cockpit. Holdings from Plaid sync, quotes/news via Finnhub, Gemini briefs with principle lenses. No broker execution. Options = curriculum only (no paid chain API).'}{' '}
          Paper allocate:{' '}
          <Link href="/lab/playground" className="underline underline-offset-2 text-amber-100">
            Playground
          </Link>
          .
        </p>
        <div className="flex flex-wrap gap-2 text-[11px] font-mono text-zinc-500">
          <span>Finnhub: {data?.finnhub_configured ? 'on' : 'off'}</span>
          <span>Gemini: {data?.gemini_configured ? 'on' : 'off'}</span>
          <span>Holdings: {data?.portfolio.holdings_count ?? 0}</span>
        </div>
      </div>

      {error && (
        <p className="text-sm text-rose-400 border border-rose-900/50 bg-rose-950/30 rounded-lg p-3" role="alert">
          {error}
        </p>
      )}

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-zinc-400 space-y-1">
              <span className="block uppercase tracking-wider">Lens</span>
              <select
                value={lens}
                onChange={(e) => setLens(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-sm text-zinc-100"
              >
                {(data?.lenses || []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-zinc-400 space-y-1">
              <span className="block uppercase tracking-wider">Focus symbol</span>
              <input
                value={focus}
                onChange={(e) => setFocus(e.target.value.toUpperCase())}
                placeholder="e.g. NVDA"
                className="bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-sm text-zinc-100 w-28"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void post({
                  action: 'generate_brief',
                  lens,
                  focus_symbol: focus || null,
                })
              }
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg"
            >
              {busy ? 'Generating…' : 'Generate brief + forecasts'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void load()}
              className="border border-zinc-700 text-zinc-300 text-sm px-3 py-2 rounded-lg hover:bg-zinc-800"
            >
              Refresh
            </button>
          </div>
          {data?.lenses.find((l) => l.id === lens) && (
            <p className="text-xs text-zinc-500 leading-relaxed">
              {data.lenses.find((l) => l.id === lens)?.summary}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
          <h2 className="text-sm font-semibold text-white">Radar</h2>
          <ul className="space-y-1 text-xs font-mono">
            {(data?.radar.quotes || []).map((q) => (
              <li key={q.symbol} className="flex justify-between gap-2 text-zinc-300">
                <span>{q.symbol}</span>
                <span>
                  ${q.price.toFixed(2)}{' '}
                  <span className={q.percent_change >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {q.percent_change.toFixed(2)}%
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Your book{' '}
            <span className="text-zinc-500 font-mono">
              ${Number(data?.portfolio.total_value || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </span>
          </h2>
          {data?.portfolio.holdings_count === 0 ? (
            <p className="text-xs text-zinc-500">
              No holdings yet. Balance Sheet → Connect Brokerage, Sync Telemetry, apply GOD MODE migration, refresh.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-zinc-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-1">Symbol</th>
                    <th className="py-1">Value</th>
                    <th className="py-1">Live</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.portfolio.enriched || []).map(({ holding, quote }) => (
                    <tr key={holding.id} className="border-t border-zinc-800 text-zinc-300">
                      <td className="py-1.5 font-mono text-indigo-300">{holding.symbol || '—'}</td>
                      <td className="py-1.5 font-mono">
                        ${Number(holding.institution_value).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="py-1.5 font-mono">
                        {quote.source === 'finnhub'
                          ? `${quote.percent_change.toFixed(2)}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 pt-2">
            vs Lab policy
          </h3>
          <ul className="space-y-1 text-xs font-mono text-zinc-400">
            {(data?.gaps || []).map((g) => (
              <li key={g.bucket} className="flex justify-between gap-2">
                <span>{g.bucket}</span>
                <span>
                  {g.actual_pct.toFixed(1)}% vs {g.target_pct.toFixed(1)}% (
                  <span className={g.gap_pct >= 0 ? 'text-amber-400' : 'text-sky-400'}>
                    {g.gap_pct >= 0 ? '+' : ''}
                    {g.gap_pct.toFixed(1)}
                  </span>
                  )
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">Policy board</h2>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ['label', 'Label'],
                ['equity_pct', 'Equity %'],
                ['bonds_pct', 'Bonds %'],
                ['cash_pct', 'Cash %'],
                ['other_pct', 'Other %'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1 text-zinc-500">
                <span>{label}</span>
                <input
                  value={String(policyDraft[key])}
                  onChange={(e) =>
                    setPolicyDraft((p) => ({
                      ...p,
                      [key]:
                        key === 'label'
                          ? e.target.value
                          : Number(e.target.value || 0),
                    }))
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-zinc-100"
                />
              </label>
            ))}
          </div>
          <textarea
            value={policyDraft.notes}
            onChange={(e) => setPolicyDraft((p) => ({ ...p, notes: e.target.value }))}
            placeholder="Notes"
            className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100 min-h-[60px]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void post({ action: 'save_policy', policy: policyDraft })}
            className="text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-semibold px-3 py-2 rounded-lg"
          >
            Save policy
          </button>
        </div>
      </section>

      {activeBrief && (
        <section className="rounded-lg border border-indigo-500/30 bg-zinc-900/60 p-5 space-y-4">
          <div className="flex flex-wrap justify-between gap-2">
            <h2 className="text-sm font-semibold text-indigo-300 uppercase tracking-wider">
              Active brief ({activeBrief.engine})
            </h2>
          </div>
          <div className="grid gap-3 md:grid-cols-3 text-sm">
            <BriefBlock title="Regime" body={activeBrief.market_regime} />
            <BriefBlock title="Portfolio critique" body={activeBrief.portfolio_critique} />
            <BriefBlock title="Principle lesson" body={activeBrief.principle_lesson} />
          </div>
          <div className="rounded-md border border-zinc-800 p-3 space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">Options classroom</p>
            <p className="text-sm font-medium text-zinc-100">{activeBrief.options_lesson.title}</p>
            <p className="text-xs text-zinc-400 leading-relaxed">{activeBrief.options_lesson.body}</p>
            <p className="text-[11px] text-amber-200/80 font-mono">
              Family: {activeBrief.options_lesson.structure_family} —{' '}
              {activeBrief.options_lesson.why_for_thesis}
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">Quiz</p>
            <p className="text-sm text-zinc-200">{activeBrief.quiz.prompt}</p>
            <p className="text-[11px] text-zinc-500">Hint: {activeBrief.quiz.good_answer_hint}</p>
          </div>
          {activeBrief.watchlist?.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-[11px]">
              {activeBrief.watchlist.map((w) => (
                <li
                  key={`${w.symbol}-${w.why}`}
                  className="border border-zinc-700 rounded-full px-2 py-0.5 text-zinc-300"
                >
                  <span className="font-mono text-indigo-300">{w.symbol}</span> · {w.why}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider">
          Forecast ledger — grade to teach the model
        </h2>
        {(data?.forecasts || []).length === 0 ? (
          <p className="text-xs text-zinc-500">No forecasts yet. Generate a brief.</p>
        ) : (
          <div className="space-y-3">
            {(data?.forecasts || []).map((f) => (
              <div key={f.id} className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-4 space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="text-sm font-mono text-indigo-300">
                    {f.symbol} · {f.direction} · {f.horizon}
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    {f.status}
                    {f.grade ? ` · ${f.grade}` : ''} · conf{' '}
                    {f.confidence != null ? Number(f.confidence).toFixed(2) : '—'}
                  </p>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">{f.thesis}</p>
                {f.status === 'open' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(['hit', 'miss', 'partial', 'skipped'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void post({ action: 'grade_forecast', forecast_id: f.id, grade: g })
                        }
                        className="text-[10px] px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider">
          Options curriculum (no chain API)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(data?.options_curriculum || []).map((c) => (
            <div key={c.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-1">
              <h3 className="text-sm font-semibold text-zinc-100">{c.title}</h3>
              <p className="text-xs text-zinc-500 leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider">News</h2>
        <ul className="space-y-2">
          {(data?.radar.news || []).slice(0, 8).map((n, i) => (
            <li key={`${n.headline}-${i}`} className="text-xs text-zinc-400">
              {n.url ? (
                <a href={n.url} target="_blank" rel="noreferrer" className="text-zinc-200 hover:text-indigo-300">
                  {n.headline}
                </a>
              ) : (
                n.headline
              )}
              <span className="text-zinc-600"> · {n.source}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function BriefBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/50 p-3 space-y-1">
      <p className="text-[10px] uppercase tracking-wider text-zinc-500">{title}</p>
      <p className="text-xs text-zinc-300 leading-relaxed">{body}</p>
    </div>
  );
}
