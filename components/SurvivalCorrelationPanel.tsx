'use client';

import { useState } from 'react';

export interface SurvivalCorrelationCandidate {
  credit_id: string;
  credit_name: string;
  credit_date: string;
  credit_amount: number;
  confidence: 'high' | 'medium';
  reason: string;
}

export interface SurvivalCorrelationGroup {
  outflow_id: string;
  outflow_name: string;
  outflow_date: string;
  outflow_amount: number;
  candidates: SurvivalCorrelationCandidate[];
}

interface SurvivalCorrelationPanelProps {
  proposals: SurvivalCorrelationGroup[];
  onResolved: () => void;
}

/**
 * Ask when auto-netting is unsure. User picks one credit or dismisses the charge
 * (persisted — same question does not return on refresh).
 */
export function SurvivalCorrelationPanel({
  proposals,
  onResolved,
}: SurvivalCorrelationPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedByOutflow, setSelectedByOutflow] = useState<Record<string, string>>({});
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  if (!proposals.length) return null;
  const visible = proposals.filter((p) => !hidden.has(p.outflow_id) && p.candidates?.length);
  if (!visible.length) return null;

  const linkSelected = async (group: SurvivalCorrelationGroup) => {
    const creditId = selectedByOutflow[group.outflow_id] || group.candidates[0]?.credit_id;
    if (!creditId) {
      setError('Select a credit to link.');
      return;
    }
    const credit = group.candidates.find((c) => c.credit_id === creditId);
    setBusyId(group.outflow_id);
    setError(null);
    try {
      const res = await fetch(`/api/transactions/${group.outflow_id}/override`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          override_reason: 'reimbursed',
          exclude_from_burn: false,
          reimbursement_tx_id: creditId,
          reimbursement_amount: credit ? Math.min(group.outflow_amount, credit.credit_amount) : undefined,
          override_note: `Confirmed correlation with ${credit?.credit_name || creditId} (${credit?.credit_date || ''})`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to link');
      setHidden((prev) => new Set(prev).add(group.outflow_id));
      onResolved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to link');
    } finally {
      setBusyId(null);
    }
  };

  const notRelated = async (group: SurvivalCorrelationGroup) => {
    setBusyId(group.outflow_id);
    setError(null);
    try {
      const res = await fetch('/api/transactions/correlation-dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outflow_id: group.outflow_id,
          credit_id: null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to dismiss');
      setHidden((prev) => new Set(prev).add(group.outflow_id));
      onResolved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to dismiss');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-zinc-900 border border-indigo-500/40 rounded-xl p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-indigo-300">
          Confirm these matches?
        </h2>
        <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
          Pick the credit that matches each charge, or mark unrelated. Your choice is saved — we
          won&apos;t ask again for the same charge. New candidate sets can still appear.
        </p>
      </div>

      {error && (
        <p className="text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}

      <div className="space-y-4">
        {visible.map((group) => {
          const busy = busyId === group.outflow_id;
          const selected =
            selectedByOutflow[group.outflow_id] || group.candidates[0]?.credit_id || '';

          return (
            <div
              key={group.outflow_id}
              className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 space-y-3"
            >
              <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-3 space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">Charge</p>
                <p className="font-medium text-zinc-100 truncate">{group.outflow_name}</p>
                <p className="text-[11px] font-mono text-zinc-500">{group.outflow_date}</p>
                <p className="font-mono text-rose-300">
                  ${group.outflow_amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </p>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Possible credits — select one
                </legend>
                {group.candidates.map((c) => (
                  <label
                    key={c.credit_id}
                    className={`flex gap-3 items-start rounded-md border p-3 cursor-pointer transition ${
                      selected === c.credit_id
                        ? 'border-indigo-500/60 bg-indigo-950/30'
                        : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`corr-${group.outflow_id}`}
                      className="mt-1"
                      checked={selected === c.credit_id}
                      disabled={busy}
                      onChange={() =>
                        setSelectedByOutflow((prev) => ({
                          ...prev,
                          [group.outflow_id]: c.credit_id,
                        }))
                      }
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-zinc-100 truncate">{c.credit_name}</p>
                        <span
                          className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded border shrink-0 ${
                            c.confidence === 'high'
                              ? 'border-emerald-800 text-emerald-400'
                              : 'border-amber-800 text-amber-400'
                          }`}
                        >
                          {c.confidence}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-zinc-500">
                        {c.credit_date} · $
                        {c.credit_amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </p>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">{c.reason}</p>
                    </div>
                  </label>
                ))}
              </fieldset>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || !selected}
                  onClick={() => void linkSelected(group)}
                  className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold px-3 py-1.5 rounded-lg"
                >
                  {busy ? 'Saving…' : 'Link selected credit'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void notRelated(group)}
                  className="text-xs border border-zinc-700 text-zinc-400 hover:bg-zinc-800 disabled:opacity-50 px-3 py-1.5 rounded-lg"
                >
                  Not related to any
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
