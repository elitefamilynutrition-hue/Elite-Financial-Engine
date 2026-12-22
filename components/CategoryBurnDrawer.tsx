'use client';

import { useMemo, useState } from 'react';
import { formatCategoryLabel } from '@/lib/format/category-label';
import {
  bucketLabel,
  categoryMatchesBucket,
  CATEGORY_BUCKETS,
  type CategoryBucketId,
} from '@/lib/analytics/category-buckets';
import { isInsuranceMerchant } from '@/lib/analytics/merchants';
import { IntentAxisLegend } from '@/components/Dashboard/IntentAxisLegend';
import {
  effectiveCategory,
  resolveIntent,
  type OverrideReason,
  type TransactionIntent,
} from '@/lib/analytics/intent';

function matchesBurnBucket(
  tx: {
    category?: string | null;
    user_category_override?: string | null;
    name?: string | null;
    merchant_name?: string | null;
  },
  bucketId: CategoryBucketId
): boolean {
  const cat = effectiveCategory(tx);
  if (isInsuranceMerchant(tx.name, tx.merchant_name) || (cat || '').toUpperCase().includes('INSURANCE')) {
    return bucketId === 'essentials';
  }
  return categoryMatchesBucket(cat, bucketId);
}

export interface BurnDrawerTransaction {
  id: string;
  amount: number;
  category: string | null;
  user_category_override?: string | null;
  date: string;
  name: string;
  merchant_name?: string | null;
  account_id?: string | null;
  transaction_intent?: string | null;
  is_internal_transfer?: boolean | null;
  user_intent_override?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  pending?: boolean | null;
}

interface CategoryBurnDrawerProps {
  bucketId: CategoryBucketId;
  transactions: BurnDrawerTransaction[];
  accountNameByPlaidId: Map<string, string>;
  onClose: () => void;
  onOverrideSaved: () => void;
}

const WINDOW_OPTIONS = [30, 90, 120] as const;

export function CategoryBurnDrawer({
  bucketId,
  transactions,
  accountNameByPlaidId,
  onClose,
  onOverrideSaved,
}: CategoryBurnDrawerProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkForId, setLinkForId] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState<(typeof WINDOW_OPTIONS)[number]>(120);
  const [merchantQuery, setMerchantQuery] = useState('');

  const windowStart = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - windowDays);
    return d;
  }, [windowDays]);

  const rows = useMemo(() => {
    const q = merchantQuery.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (!matchesBurnBucket(tx, bucketId)) return false;
        const amt = Number(tx.amount || 0);
        if (amt <= 0) return false;
        const txDate = new Date(tx.date);
        if (txDate < windowStart) return false;
        if (q) {
          const blob = `${tx.name || ''} ${tx.merchant_name || ''}`.toLowerCase();
          if (!blob.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, bucketId, windowStart, merchantQuery]);

  const inflowCandidates = useMemo(() => {
    return transactions
      .filter((tx) => {
        if (Number(tx.amount) >= 0) return false;
        const txDate = new Date(tx.date);
        return txDate >= windowStart;
      })
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 60);
  }, [transactions, windowStart]);

  const applyOverride = async (
    txId: string,
    body: Record<string, unknown>
  ) => {
    setBusyId(txId);
    setError(null);
    try {
      const res = await fetch(`/api/transactions/${txId}/override`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Override failed');
      setLinkForId(null);
      onOverrideSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Override failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-zinc-900 border-l border-zinc-800 shadow-2xl z-50 flex flex-col">
      <div className="flex justify-between items-start p-4 border-b border-zinc-800 bg-zinc-950 gap-3">
        <div className="min-w-0 space-y-2">
          <h3 className="font-bold text-white text-sm">{bucketLabel(bucketId)}</h3>
          <p className="text-xs text-zinc-400">
            Trailing {windowDays} days · {rows.length} transaction{rows.length === 1 ? '' : 's'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-md border border-zinc-700 overflow-hidden">
              {WINDOW_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setWindowDays(d)}
                  className={`text-[10px] px-2 py-1 font-mono ${
                    windowDays === d
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <input
              type="search"
              value={merchantQuery}
              onChange={(e) => setMerchantQuery(e.target.value)}
              placeholder="Search merchant…"
              className="bg-zinc-900 border border-zinc-700 rounded-md px-2 py-1 text-[11px] text-zinc-100 w-40 placeholder:text-zinc-600"
            />
          </div>
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs font-mono shrink-0">
          [Close]
        </button>
      </div>

      {error && (
        <p className="px-4 py-2 text-xs text-rose-400 border-b border-zinc-800">{error}</p>
      )}

      <div className="px-4 pt-3">
        <IntentAxisLegend compact />
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {rows.length === 0 ? (
          <p className="text-sm text-zinc-500 text-center py-10">
            No transactions in this bucket for the last {windowDays} days
            {merchantQuery.trim() ? ` matching “${merchantQuery.trim()}”` : ''}.
          </p>
        ) : (
          rows.map((tx) => {
            const intent = resolveIntent(tx);
            const accountLabel = tx.account_id
              ? accountNameByPlaidId.get(tx.account_id) || tx.account_id
              : '—';
            const busy = busyId === tx.id;

            return (
              <div
                key={tx.id}
                className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 space-y-2"
              >
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-100 truncate">{tx.name}</p>
                    <p className="text-[11px] text-zinc-500 font-mono">{tx.date}</p>
                  </div>
                  <p className="text-sm font-mono text-zinc-200 shrink-0">
                    ${Number(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                  <span>{accountLabel}</span>
                  <span className="uppercase tracking-wide text-zinc-400">{intent}</span>
                  <span>{formatCategoryLabel(effectiveCategory(tx))}</span>
                  {tx.user_category_override ? (
                    <span className="text-indigo-300">recategorized</span>
                  ) : null}
                  {tx.exclude_from_burn ? (
                    <span className="text-amber-400">Excluded from burn</span>
                  ) : null}
                  {tx.override_reason ? (
                    <span className="text-indigo-400">{tx.override_reason}</span>
                  ) : null}
                </div>

                <label className="block text-[10px] text-zinc-500 pt-1">
                  Move to category
                  <select
                    disabled={busy}
                    defaultValue=""
                    onChange={(e) => {
                      const value = e.target.value as CategoryBucketId | '';
                      e.target.value = '';
                      if (!value) return;
                      void applyOverride(tx.id, { category_bucket: value });
                    }}
                    className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded-md px-2 py-1.5 text-[11px] text-zinc-200 disabled:opacity-40"
                  >
                    <option value="" disabled>
                      Reassign burn bucket…
                    </option>
                    {CATEGORY_BUCKETS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(
                    [
                      ['one_off', 'One-off'],
                      ['gift', 'Gift'],
                      ['reimbursed', 'Reimbursed'],
                      ['business', 'Business'],
                    ] as [OverrideReason, string][]
                  ).map(([reason, label]) => (
                    <button
                      key={reason}
                      disabled={busy}
                      onClick={() =>
                        applyOverride(tx.id, {
                          override_reason: reason,
                          exclude_from_burn: true,
                          user_intent_override:
                            reason === 'reimbursed' || reason === 'business'
                              ? 'transfer'
                              : undefined,
                        })
                      }
                      className="text-[10px] px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      {label}
                    </button>
                  ))}
                  {(['survival', 'creep', 'offense', 'transfer'] as TransactionIntent[]).map(
                    (forced) => (
                      <button
                        key={forced}
                        disabled={busy}
                        onClick={() =>
                          applyOverride(tx.id, {
                            user_intent_override: forced,
                            override_reason: 'miscategorized',
                            exclude_from_burn: false,
                          })
                        }
                        className="text-[10px] px-2 py-1 rounded border border-zinc-700 text-zinc-400 hover:bg-zinc-800 disabled:opacity-40"
                      >
                        → {forced}
                      </button>
                    )
                  )}
                  <button
                    disabled={busy}
                    onClick={() => setLinkForId(linkForId === tx.id ? null : tx.id)}
                    className="text-[10px] px-2 py-1 rounded border border-indigo-700/60 text-indigo-300 hover:bg-indigo-950 disabled:opacity-40"
                  >
                    Link deposit
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => applyOverride(tx.id, { clear: true })}
                    className="text-[10px] px-2 py-1 rounded border border-zinc-700 text-zinc-500 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Reset
                  </button>
                </div>

                {linkForId === tx.id && (
                  <div className="mt-2 border-t border-zinc-800 pt-2 space-y-1.5">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-wider">
                      Pick matching inflow (reimbursement)
                    </p>
                    {inflowCandidates.length === 0 ? (
                      <p className="text-xs text-zinc-600">No inflows in recent feed.</p>
                    ) : (
                      inflowCandidates.map((inflow) => (
                        <button
                          key={inflow.id}
                          disabled={busy}
                          onClick={() =>
                            applyOverride(tx.id, {
                              override_reason: 'reimbursed',
                              exclude_from_burn: true,
                              user_intent_override: 'transfer',
                              reimbursement_tx_id: inflow.id,
                            })
                          }
                          className="w-full text-left text-xs px-2 py-1.5 rounded bg-zinc-900 border border-zinc-800 hover:border-indigo-600 text-zinc-300 disabled:opacity-40"
                        >
                          <span className="font-mono text-zinc-500">{inflow.date}</span>{' '}
                          {inflow.name}{' '}
                          <span className="text-emerald-400">
                            ${Math.abs(Number(inflow.amount)).toFixed(2)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
