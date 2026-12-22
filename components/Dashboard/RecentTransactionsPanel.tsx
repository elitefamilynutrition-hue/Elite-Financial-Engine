'use client';

import React, { useMemo, useState } from 'react';
import { formatCategoryLabel } from '@/lib/format/category-label';
import { resolveIntent, type OverrideReason, type TransactionIntent } from '@/lib/analytics/intent';

export interface LedgerTransaction {
  id: string;
  date: string;
  name: string;
  merchant_name?: string | null;
  amount: number;
  category?: string | null;
  user_category_override?: string | null;
  transaction_intent?: string | null;
  user_intent_override?: string | null;
  is_internal_transfer?: boolean | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
}

type IntentFilter = 'all' | TransactionIntent;

const INTENT_BADGE: Record<TransactionIntent, string> = {
  survival: 'bg-amber-950/60 text-amber-300 border-amber-800/70',
  creep: 'bg-rose-950/60 text-rose-300 border-rose-800/70',
  transfer: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  offense: 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70',
};

export default function RecentTransactionsPanel({
  transactions,
  onOverrideSaved,
}: {
  transactions: LedgerTransaction[];
  onOverrideSaved: () => void;
}) {
  const [query, setQuery] = useState('');
  const [intentFilter, setIntentFilter] = useState<IntentFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      const intent = resolveIntent(tx);
      if (intentFilter !== 'all' && intent !== intentFilter) return false;
      if (!q) return true;
      const hay = [
        tx.name,
        tx.merchant_name || '',
        tx.category || '',
        tx.user_category_override || '',
        formatCategoryLabel(tx.user_category_override || tx.category),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [transactions, query, intentFilter]);

  const applyOverride = async (
    txId: string,
    payload: {
      user_intent_override?: TransactionIntent;
      exclude_from_burn?: boolean;
      override_reason?: OverrideReason;
      clear?: boolean;
    }
  ) => {
    setBusyId(txId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/transactions/${txId}/override`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Override failed (${res.status})`);
      }
      onOverrideSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Override failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Recent Transactions</h2>
          <p className="text-xs text-zinc-500">
            Showing {filtered.length} of {transactions.length} transactions (120d window). Click an
            intent pill to reclassify inline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search merchant or category..."
            className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 w-56"
          />
          <div className="flex bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px]">
            {(['all', 'survival', 'creep', 'transfer', 'offense'] as IntentFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setIntentFilter(tab)}
                className={`px-2.5 py-1 rounded capitalize transition ${
                  intentFilter === tab
                    ? 'bg-zinc-800 text-white font-semibold'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-800 rounded-lg px-3 py-2">
          {errorMsg}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="border border-dashed border-zinc-800 rounded-xl p-6 text-center text-zinc-500 text-sm">
          {transactions.length === 0
            ? 'No transaction history ingested yet.'
            : 'No transactions match your current filter.'}
        </div>
      ) : (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950 border-b border-zinc-800 text-zinc-400 uppercase text-xs">
              <tr>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Description</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Intent</th>
                <th className="p-3.5">Quick Override</th>
                <th className="p-3.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {filtered.slice(0, 150).map((tx) => {
                const intent = resolveIntent(tx);
                const isBusy = busyId === tx.id;
                const hasOverride = Boolean(
                  tx.user_intent_override || tx.user_category_override || tx.exclude_from_burn
                );
                return (
                  <tr key={tx.id} className="hover:bg-zinc-800/40 transition">
                    <td className="p-3.5 text-zinc-400 font-mono text-xs whitespace-nowrap">
                      {tx.date}
                    </td>
                    <td className="p-3.5 font-medium text-zinc-200 max-w-xs truncate">
                      {tx.name}
                      {tx.override_reason === 'gift' ? (
                        <span className="ml-2 text-[10px] text-pink-400">gift · excluded</span>
                      ) : tx.exclude_from_burn ? (
                        <span className="ml-2 text-[10px] text-amber-500">excluded</span>
                      ) : null}
                    </td>
                    <td className="p-3.5 text-zinc-400 text-xs">
                      {formatCategoryLabel(tx.user_category_override || tx.category)}
                      {tx.user_category_override ? (
                        <span className="ml-1.5 text-[10px] text-indigo-400">edited</span>
                      ) : null}
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`inline-block text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${INTENT_BADGE[intent]}`}
                      >
                        {intent}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {(['survival', 'creep', 'transfer'] as TransactionIntent[]).map((target) => (
                          <button
                            key={target}
                            type="button"
                            disabled={isBusy || intent === target}
                            onClick={() =>
                              void applyOverride(tx.id, {
                                user_intent_override: target,
                                override_reason: 'miscategorized',
                              })
                            }
                            className="text-[10px] px-1.5 py-0.5 rounded border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600 disabled:opacity-30 capitalize"
                          >
                            {target}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void applyOverride(tx.id, {
                              exclude_from_burn: true,
                              override_reason: 'gift',
                            })
                          }
                          className="text-[10px] px-1.5 py-0.5 rounded border border-pink-800/60 text-pink-300/90 hover:border-pink-500 disabled:opacity-30"
                        >
                          Gift
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void applyOverride(tx.id, {
                              exclude_from_burn: !tx.exclude_from_burn,
                              override_reason: 'one_off',
                            })
                          }
                          className="text-[10px] px-1.5 py-0.5 rounded border border-zinc-800 text-amber-400/80 hover:border-amber-600 disabled:opacity-30"
                        >
                          {tx.exclude_from_burn ? 'Include' : 'Exclude'}
                        </button>
                        {hasOverride && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void applyOverride(tx.id, { clear: true })}
                            className="text-[10px] px-1.5 py-0.5 rounded border border-zinc-800 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </td>
                    <td
                      className={`p-3.5 text-right font-mono font-semibold whitespace-nowrap ${
                        tx.amount > 0 ? 'text-zinc-100' : 'text-emerald-400'
                      }`}
                    >
                      ${Number(tx.amount).toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
