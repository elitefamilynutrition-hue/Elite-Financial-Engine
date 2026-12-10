'use client';

import { useCallback, useEffect, useState } from 'react';

type Snapshot = {
  portfolio: {
    id: string;
    cash: number;
    starting_cash: number;
    status: string;
    stop_reason: string | null;
  };
  positions: {
    symbol: string;
    asset_class: string;
    quantity: number;
    avg_cost: number;
    mark: number;
    mark_source: string;
    market_value: number;
  }[];
  equity: number;
  pending_proposals: {
    id: string;
    thesis: string;
    risk_notes: string;
    legs: unknown;
    created_at: string;
  }[];
  recent_orders: {
    id: string;
    symbol: string;
    side: string;
    quantity: number;
    fill_price: number;
    filled_at: string;
  }[];
  recent_digests: { id: string; kind: string; body: string; created_at: string; equity: number }[];
};

export default function LabPlaygroundPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [suggestions, setSuggestions] = useState<
    { kind: string; severity: string; title: string; detail: string }[]
  >([]);
  const [signals, setSignals] = useState<
    { source: string; symbol?: string | null; headline: string }[]
  >([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signalHeadline, setSignalHeadline] = useState('');
  const [signalSymbol, setSignalSymbol] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch('/api/lab/playground');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || `Load failed (${res.status})`);
      return;
    }
    setSnapshot(data.snapshot);
    setSuggestions(data.suggestions?.suggestions || []);
    setSignals(data.signals || []);
    setDisclaimer(data.disclaimer || '');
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `${action} failed`);
      setMsg(
        action === 'propose'
          ? `Proposal ready (${data.engine || 'manual'}). Approve or reject.`
          : action === 'digest'
            ? 'Digest saved.'
            : `${action} ok.`
      );
      if (data.snapshot) setSnapshot(data.snapshot);
      else await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · Playground</p>
        <h1 className="text-2xl font-bold text-white">$100 paper portfolio</h1>
        <p className="text-sm text-amber-200/90 border border-amber-900/50 bg-amber-950/30 rounded-lg p-3 leading-relaxed">
          Approve-to-trade paper fills only. Stocks/ETFs, max 4 names, max ~40% per name. No live
          broker execution. Fidelity/Plaid section is <strong>read-only suggestions</strong>. Apply
          migration <code className="text-amber-100">20261210000000_lab_paper_playground.sql</code>{' '}
          in Supabase first.
        </p>
        {disclaimer && <p className="text-xs text-zinc-500">{disclaimer}</p>}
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
          disabled={busy}
          onClick={() => run('propose')}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold py-2 px-4 rounded-lg text-sm"
        >
          Propose allocation
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('digest', { kind: 'weekly' })}
          className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 font-semibold py-2 px-4 rounded-lg text-sm"
        >
          Weekly digest
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('reset')}
          className="bg-zinc-950 hover:bg-zinc-900 border border-zinc-700 disabled:opacity-50 text-zinc-300 font-semibold py-2 px-4 rounded-lg text-sm"
        >
          Reset to $100
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => load()}
          className="text-zinc-400 hover:text-zinc-200 text-sm px-2"
        >
          Refresh
        </button>
      </div>

      {snapshot && (
        <section className="grid gap-4 sm:grid-cols-3 text-sm">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <p className="text-xs text-zinc-500 uppercase">Equity</p>
            <p className="text-2xl font-bold text-white">${snapshot.equity.toFixed(2)}</p>
            <p className="text-xs text-zinc-500 mt-1">
              Start ${snapshot.portfolio.starting_cash.toFixed(2)} ·{' '}
              <span
                className={
                  snapshot.portfolio.status === 'active' ? 'text-emerald-400' : 'text-rose-400'
                }
              >
                {snapshot.portfolio.status}
              </span>
            </p>
            {snapshot.portfolio.stop_reason && (
              <p className="text-xs text-rose-300 mt-1">{snapshot.portfolio.stop_reason}</p>
            )}
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <p className="text-xs text-zinc-500 uppercase">Cash</p>
            <p className="text-2xl font-bold text-zinc-100">
              ${snapshot.portfolio.cash.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <p className="text-xs text-zinc-500 uppercase">Positions</p>
            <p className="text-2xl font-bold text-zinc-100">{snapshot.positions.length}/4</p>
          </div>
        </section>
      )}

      {snapshot && snapshot.positions.length > 0 && (
        <section className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm text-left">
            <thead className="bg-zinc-900 text-zinc-400 text-xs uppercase">
              <tr>
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Qty</th>
                <th className="px-3 py-2">Avg</th>
                <th className="px-3 py-2">Mark</th>
                <th className="px-3 py-2">Value</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.positions.map((p) => (
                <tr key={p.symbol} className="border-t border-zinc-800 text-zinc-300">
                  <td className="px-3 py-2 font-mono text-indigo-300">
                    {p.symbol}{' '}
                    <span className="text-[10px] text-zinc-600">{p.mark_source}</span>
                  </td>
                  <td className="px-3 py-2">{p.quantity.toFixed(4)}</td>
                  <td className="px-3 py-2">${p.avg_cost.toFixed(2)}</td>
                  <td className="px-3 py-2">${p.mark.toFixed(2)}</td>
                  <td className="px-3 py-2">${p.market_value.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Pending proposals (approve to fill)</h2>
        {(snapshot?.pending_proposals || []).length === 0 ? (
          <p className="text-xs text-zinc-500">None. Click Propose allocation.</p>
        ) : (
          (snapshot?.pending_proposals || []).map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-2 text-sm"
            >
              <p className="text-zinc-200">{p.thesis}</p>
              <p className="text-xs text-zinc-500">{p.risk_notes}</p>
              <pre className="text-[11px] text-zinc-400 whitespace-pre-wrap overflow-x-auto">
                {JSON.stringify(p.legs, null, 2)}
              </pre>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run('approve', { proposal_id: p.id })}
                  className="bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold py-1.5 px-3 rounded text-xs"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run('reject', { proposal_id: p.id })}
                  className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 font-semibold py-1.5 px-3 rounded text-xs"
                >
                  Reject
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Signals (Form 4 / news / manual)</h2>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="text-xs text-zinc-400">
            Symbol
            <input
              value={signalSymbol}
              onChange={(e) => setSignalSymbol(e.target.value)}
              className="mt-1 block bg-zinc-950 border border-zinc-700 rounded px-2 py-1.5 text-sm w-24"
              placeholder="VTI"
            />
          </label>
          <label className="text-xs text-zinc-400 flex-1 min-w-[12rem]">
            Headline
            <input
              value={signalHeadline}
              onChange={(e) => setSignalHeadline(e.target.value)}
              className="mt-1 block w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1.5 text-sm"
              placeholder="Form 4 Code P …"
            />
          </label>
          <button
            type="button"
            disabled={busy || !signalHeadline.trim()}
            onClick={() =>
              run('signal', {
                source: 'form4',
                symbol: signalSymbol || null,
                headline: signalHeadline,
              }).then(() => {
                setSignalHeadline('');
              })
            }
            className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-sm py-2 px-3 rounded-lg"
          >
            Add signal
          </button>
        </div>
        <ul className="text-xs text-zinc-500 space-y-1">
          {signals.map((s, i) => (
            <li key={`${s.headline}-${i}`}>
              <span className="text-zinc-400">[{s.source}]</span>{' '}
              {s.symbol && <span className="font-mono text-indigo-300">{s.symbol} </span>}
              {s.headline}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-white">Fidelity / Plaid (read-only)</h2>
        <ul className="space-y-2 text-sm">
          {suggestions.map((s) => (
            <li
              key={s.title}
              className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-zinc-300"
            >
              <p className="font-medium text-zinc-100">
                {s.title}{' '}
                <span className="text-[10px] uppercase text-zinc-500">{s.severity}</span>
              </p>
              <p className="text-xs text-zinc-500 mt-1">{s.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      {snapshot && snapshot.recent_digests.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-white">Digests</h2>
          {snapshot.recent_digests.map((d) => (
            <pre
              key={d.id}
              className="text-xs text-zinc-400 whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-3"
            >
              {d.body}
            </pre>
          ))}
        </section>
      )}

      {snapshot && snapshot.recent_orders.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-white">Recent paper fills</h2>
          <ul className="text-xs text-zinc-500 space-y-1 font-mono">
            {snapshot.recent_orders.map((o) => (
              <li key={o.id}>
                {o.filled_at.slice(0, 19)} {o.side} {o.symbol} qty={Number(o.quantity).toFixed(4)} @
                ${Number(o.fill_price).toFixed(2)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
