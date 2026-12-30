'use client';

import React, { useMemo, useState } from 'react';
import { formatCategoryLabel } from '@/lib/format/category-label';
import { resolveIntent, type TransactionIntent } from '@/lib/analytics/intent';
import { bucketLabel } from '@/lib/analytics/category-buckets';
import { resolveSpendCategory } from '@/lib/analytics/classification';
import { TransactionEditor, type EditorTransaction } from '@/components/TransactionEditor';

export interface LedgerTransaction extends EditorTransaction {
  is_internal_transfer?: boolean | null;
  learned_rule_id?: string | null;
  canonical_display_name?: string | null;
}

type IntentFilter = 'all' | TransactionIntent;

interface LearnedRule {
  id?: string;
  match_key: string;
  match_kind: string;
  spend_category?: string | null;
  intent?: string | null;
}

const INTENT_BADGE: Record<TransactionIntent, string> = {
  survival: 'bg-amber-950/60 text-amber-300 border-amber-800/70',
  creep: 'bg-rose-950/60 text-rose-300 border-rose-800/70',
  transfer: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  offense: 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70',
};

export default function RecentTransactionsPanel({
  transactions,
  rules = [],
  onOverrideSaved,
}: {
  transactions: LedgerTransaction[];
  rules?: LearnedRule[];
  onOverrideSaved: () => void;
}) {
  const [query, setQuery] = useState('');
  const [intentFilter, setIntentFilter] = useState<IntentFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { id: string; spend_category?: string; intent?: string; reason?: string }[]
  >([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      const intent = resolveIntent(tx);
      if (intentFilter !== 'all' && intent !== intentFilter) return false;
      if (!q) return true;
      const hay = [
        tx.name,
        tx.merchant_name || '',
        tx.canonical_display_name || '',
        tx.category || '',
        tx.user_spend_category || '',
        formatCategoryLabel(tx.user_category_override || tx.category),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [transactions, query, intentFilter]);

  const inflows = useMemo(
    () =>
      transactions
        .filter((tx) => Number(tx.amount) < 0)
        .map((tx) => ({
          id: tx.id,
          date: tx.date,
          name: tx.canonical_display_name || tx.name,
          amount: Number(tx.amount),
        })),
    [transactions]
  );

  const applyOverride = async (txId: string, payload: Record<string, unknown>) => {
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

  const deleteRule = async (id?: string) => {
    if (!id) return;
    setErrorMsg(null);
    const res = await fetch('/api/classification-rules', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setErrorMsg(data.error || 'Could not delete rule');
      return;
    }
    onOverrideSaved();
  };

  const suggestP2P = async () => {
    setSuggesting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/transactions/p2p-suggest', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Suggestion failed');
      setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suggestion failed');
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Recent Transactions</h2>
          <p className="text-xs text-zinc-500">
            Showing {filtered.length} of {transactions.length} transactions (120d window). Open a
            row to recategorize, learn a merchant rule, or split a reimbursement.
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
          <button
            type="button"
            onClick={() => void suggestP2P()}
            disabled={suggesting}
            className="text-[11px] px-2.5 py-1.5 rounded border border-indigo-700 text-indigo-300"
          >
            {suggesting ? 'Suggesting…' : 'Suggest P2P labels'}
          </button>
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

      {suggestions.length > 0 && (
        <div className="rounded-lg border border-indigo-900 bg-indigo-950/30 p-3 space-y-2">
          <p className="text-[11px] uppercase tracking-wider text-indigo-300">AI suggestions — confirm to learn</p>
          {suggestions.map((suggestion) => {
            const tx = transactions.find((row) => row.id === suggestion.id);
            if (!tx) return null;
            return (
              <div key={suggestion.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-300">
                  {tx.name} → {suggestion.spend_category || 'other'} / {suggestion.intent || 'survival'}
                  {suggestion.reason ? ` · ${suggestion.reason}` : ''}
                </span>
                <button
                  type="button"
                  className="rounded border border-indigo-600 px-2 py-1 text-[10px] text-indigo-200"
                  onClick={() =>
                    void applyOverride(tx.id, {
                      category_bucket: suggestion.spend_category,
                      user_intent_override: suggestion.intent,
                      learn_rule: true,
                    })
                  }
                >
                  Confirm
                </button>
              </div>
            );
          })}
        </div>
      )}

      {rules.length > 0 && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Learned rules</p>
          {rules.map((rule) => (
            <div key={rule.id || rule.match_key} className="flex justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                {rule.match_kind}: {rule.match_key} → {rule.spend_category || '—'} / {rule.intent || 'auto'}
              </span>
              <button type="button" onClick={() => void deleteRule(rule.id)} className="text-zinc-500 hover:text-white">
                Remove
              </button>
            </div>
          ))}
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
                <th className="p-3.5">Edit</th>
                <th className="p-3.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {filtered.slice(0, 150).map((tx) => {
                const intent = resolveIntent(tx);
                const spend = resolveSpendCategory(tx);
                return (
                  <React.Fragment key={tx.id}>
                    <tr className="hover:bg-zinc-800/40 transition">
                      <td className="p-3.5 text-zinc-400 font-mono text-xs whitespace-nowrap">{tx.date}</td>
                      <td className="p-3.5 font-medium text-zinc-200 max-w-xs truncate">
                        {tx.canonical_display_name || tx.name}
                        {tx.override_reason === 'gift' ? (
                          <span className="ml-2 text-[10px] text-pink-400">gift · excluded</span>
                        ) : tx.exclude_from_burn ? (
                          <span className="ml-2 text-[10px] text-amber-500">excluded</span>
                        ) : Number(tx.reimbursed_amount || 0) > 0 ? (
                          <span className="ml-2 text-[10px] text-indigo-300">
                            split −${Number(tx.reimbursed_amount).toFixed(0)}
                          </span>
                        ) : null}
                      </td>
                      <td className="p-3.5 text-zinc-400 text-xs">
                        {bucketLabel(spend)}
                        {tx.user_spend_category || tx.user_category_override ? (
                          <span className="ml-1.5 text-[10px] text-indigo-400">edited</span>
                        ) : tx.learned_spend_category ? (
                          <span className="ml-1.5 text-[10px] text-emerald-400">learned</span>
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
                        <button
                          type="button"
                          onClick={() => setOpenId(openId === tx.id ? null : tx.id)}
                          className="text-[10px] px-2 py-1 rounded border border-zinc-700 text-zinc-300"
                        >
                          {openId === tx.id ? 'Close' : 'Edit'}
                        </button>
                      </td>
                      <td
                        className={`p-3.5 text-right font-mono font-semibold whitespace-nowrap ${
                          tx.amount > 0 ? 'text-zinc-100' : 'text-emerald-400'
                        }`}
                      >
                        ${Number(tx.amount).toFixed(2)}
                      </td>
                    </tr>
                    {openId === tx.id && (
                      <tr>
                        <td colSpan={6} className="p-3 bg-zinc-950">
                          <TransactionEditor
                            tx={tx}
                            inflows={inflows}
                            busy={busyId === tx.id}
                            onApply={(payload) => applyOverride(tx.id, payload)}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
