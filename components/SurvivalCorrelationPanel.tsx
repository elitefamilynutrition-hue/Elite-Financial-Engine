'use client';

import { useState } from 'react';

export interface SurvivalCorrelationItem {
  id: string;
  outflow_id: string;
  outflow_name: string;
  outflow_date: string;
  outflow_amount: number;
  credit_id: string;
  credit_name: string;
  credit_date: string;
  credit_amount: number;
  confidence: 'high' | 'medium';
  reason: string;
}

interface SurvivalCorrelationPanelProps {
  proposals: SurvivalCorrelationItem[];
  onResolved: () => void;
}

/**
 * Ask the operator when auto-netting is unsure — e.g. Root charge vs AMEX credit.
 */
export function SurvivalCorrelationPanel({
  proposals,
  onResolved,
}: SurvivalCorrelationPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  if (!proposals.length) return null;
  const visible = proposals.filter((p) => !dismissed.has(p.id));
  if (!visible.length) return null;

  const confirmLink = async (p: SurvivalCorrelationItem) => {
    setBusyId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/transactions/${p.outflow_id}/override`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          override_reason: 'reimbursed',
          exclude_from_burn: true,
          user_intent_override: 'transfer',
          reimbursement_tx_id: p.credit_id,
          override_note: `Confirmed correlation with ${p.credit_name} (${p.credit_date})`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to link');
      setDismissed((prev) => new Set(prev).add(p.id));
      onResolved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to link');
    } finally {
      setBusyId(null);
    }
  };

  const notRelated = (id: string) => {
    setDismissed((prev) => new Set(prev).add(id));
  };

  return (
    <section className="bg-zinc-900 border border-indigo-500/40 rounded-xl p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-indigo-300">
          Confirm these matches?
        </h2>
        <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
          Found charges that look like they line up with credits/refunds on another account — but
          we&apos;re not certain enough to auto-net them into Survival Floor. Confirm to link
          (exclude from burn/floor) or dismiss if unrelated.
        </p>
      </div>

      {error && (
        <p className="text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}

      <div className="space-y-3">
        {visible.map((p) => {
          const busy = busyId === p.id;
          return (
            <div
              key={p.id}
              className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-[11px] text-zinc-400 leading-relaxed max-w-xl">{p.reason}</p>
                <span
                  className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded border ${
                    p.confidence === 'high'
                      ? 'border-emerald-800 text-emerald-400'
                      : 'border-amber-800 text-amber-400'
                  }`}
                >
                  {p.confidence} confidence
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Charge</p>
                  <p className="font-medium text-zinc-100 truncate">{p.outflow_name}</p>
                  <p className="text-[11px] font-mono text-zinc-500">{p.outflow_date}</p>
                  <p className="font-mono text-rose-300">
                    ${p.outflow_amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Possible credit</p>
                  <p className="font-medium text-zinc-100 truncate">{p.credit_name}</p>
                  <p className="text-[11px] font-mono text-zinc-500">{p.credit_date}</p>
                  <p className="font-mono text-emerald-300">
                    ${p.credit_amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmLink(p)}
                  className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold px-3 py-1.5 rounded-lg"
                >
                  {busy ? 'Linking…' : 'Yes — same event (link & exclude)'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => notRelated(p.id)}
                  className="text-xs border border-zinc-700 text-zinc-400 hover:bg-zinc-800 disabled:opacity-50 px-3 py-1.5 rounded-lg"
                >
                  No — not related
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
