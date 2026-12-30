'use client';

import { useMemo, useState } from 'react';
import {
  CATEGORY_BUCKETS,
  bucketLabel,
  type CategoryBucketId,
} from '@/lib/analytics/category-buckets';
import { resolveIntent, type TransactionIntent } from '@/lib/analytics/intent';
import { isP2PName, merchantNetKey } from '@/lib/analytics/merchants';
import { resolveSpendCategory } from '@/lib/analytics/classification';

export interface EditorTransaction {
  id: string;
  date: string;
  name: string;
  merchant_name?: string | null;
  amount: number;
  category?: string | null;
  user_category_override?: string | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
  transaction_intent?: string | null;
  user_intent_override?: string | null;
  learned_intent?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  reimbursed_amount?: number | null;
}

export interface EditorInflow {
  id: string;
  date: string;
  name: string;
  amount: number;
}

export function TransactionEditor({
  tx,
  inflows,
  busy,
  onApply,
}: {
  tx: EditorTransaction;
  inflows: EditorInflow[];
  busy?: boolean;
  onApply: (payload: Record<string, unknown>) => Promise<void> | void;
}) {
  const [customLabel, setCustomLabel] = useState('');
  const [learn, setLearn] = useState(true);
  const [splitCategories, setSplitCategories] = useState<CategoryBucketId[]>([
    'housing',
    'utilities',
    'groceries',
    'daycare',
  ]);
  const [linkId, setLinkId] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
  const spend = resolveSpendCategory(tx);
  const intent = resolveIntent(tx);
  const person = isP2PName(tx.name, tx.merchant_name);
  const matchKey = merchantNetKey(tx.name, tx.merchant_name);

  const nearbyInflows = useMemo(() => inflows.slice(0, 40), [inflows]);

  return (
    <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>
          {bucketLabel(spend)} · {intent}
          {tx.learned_spend_category || tx.learned_intent ? ' · learned' : ''}
        </span>
        <span className="font-mono">{matchKey}</span>
      </div>

      <label className="block text-[10px] text-zinc-500">
        Spend category
        <select
          disabled={busy}
          value={CATEGORY_BUCKETS.some((b) => b.id === spend) ? spend : ''}
          onChange={(e) => {
            const value = e.target.value as CategoryBucketId;
            if (!value) return;
            void onApply({
              category_bucket: value,
              learn_rule: learn,
              match_kind: person ? 'person' : 'merchant',
              applies_to_categories: person ? splitCategories : [],
            });
          }}
          className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-200"
        >
          <option value="">Choose category…</option>
          {CATEGORY_BUCKETS.map((bucket) => (
            <option key={bucket.id} value={bucket.id}>
              {bucket.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex gap-2">
        <input
          value={customLabel}
          onChange={(e) => setCustomLabel(e.target.value)}
          placeholder="Custom category"
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-100"
        />
        <button
          type="button"
          disabled={busy || !customLabel.trim()}
          onClick={() =>
            void onApply({
              custom_category_label: customLabel.trim(),
              learn_rule: learn,
              match_kind: person ? 'person' : 'merchant',
            })
          }
          className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300"
        >
          Save custom
        </button>
      </div>

      <div className="flex flex-wrap gap-1">
        {(['survival', 'creep', 'offense', 'transfer'] as TransactionIntent[]).map((forced) => (
          <button
            key={forced}
            type="button"
            disabled={busy}
            onClick={() =>
              void onApply({
                user_intent_override: forced,
                override_reason: 'miscategorized',
                exclude_from_burn: false,
                learn_rule: learn,
                match_kind: person ? 'person' : 'merchant',
                category_bucket: CATEGORY_BUCKETS.some((b) => b.id === spend) ? spend : undefined,
              })
            }
            className="rounded border border-zinc-700 px-2 py-1 text-[10px] capitalize text-zinc-300"
          >
            {forced}
          </button>
        ))}
      </div>

      {person && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            This person splits these costs with me
          </p>
          <div className="flex flex-wrap gap-1">
            {(['housing', 'utilities', 'groceries', 'daycare', 'fuel'] as CategoryBucketId[]).map(
              (id) => {
                const on = splitCategories.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      setSplitCategories((prev) =>
                        on ? prev.filter((item) => item !== id) : [...prev, id]
                      )
                    }
                    className={`rounded border px-2 py-0.5 text-[10px] ${
                      on ? 'border-indigo-500 text-indigo-300' : 'border-zinc-700 text-zinc-500'
                    }`}
                  >
                    {bucketLabel(id)}
                  </button>
                );
              }
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onApply({
                learn_rule: true,
                match_kind: 'person',
                applies_to_categories: splitCategories,
                category_bucket: CATEGORY_BUCKETS.some((b) => b.id === spend) ? spend : 'other',
              })
            }
            className="rounded border border-indigo-700 px-2 py-1 text-[10px] text-indigo-300"
          >
            Remember this person&apos;s splits
          </button>
        </div>
      )}

      {Number(tx.amount) > 0 && (
        <div className="space-y-1 border-t border-zinc-800 pt-2">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            Link a reimbursement / split deposit
          </p>
          <select
            value={linkId}
            onChange={(e) => setLinkId(e.target.value)}
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-200"
          >
            <option value="">Choose inflow…</option>
            {nearbyInflows.map((inflow) => (
              <option key={inflow.id} value={inflow.id}>
                {inflow.date} · {inflow.name} · ${Math.abs(Number(inflow.amount)).toFixed(2)}
              </option>
            ))}
          </select>
          <input
            value={splitAmount}
            onChange={(e) => setSplitAmount(e.target.value)}
            placeholder="Amount reimbursed (leave blank for full match)"
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-100"
          />
          <button
            type="button"
            disabled={busy || !linkId}
            onClick={() =>
              void onApply({
                reimbursement_tx_id: linkId,
                reimbursement_amount: splitAmount ? Number(splitAmount) : undefined,
                override_reason: 'reimbursed',
                exclude_from_burn: false,
                learn_rule: learn,
              })
            }
            className="rounded border border-indigo-700 px-2 py-1 text-[10px] text-indigo-300"
          >
            Apply split
          </button>
        </div>
      )}

      <label className="flex items-center gap-2 text-[11px] text-zinc-400">
        <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
        Always treat {matchKey} this way
      </label>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onApply({ override_reason: 'one_off', exclude_from_burn: true })}
          className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-300"
        >
          One-off
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onApply({ override_reason: 'gift', exclude_from_burn: true })}
          className="rounded border border-pink-800 px-2 py-1 text-[10px] text-pink-300"
        >
          Gift
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onApply({ clear: true })}
          className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-500"
        >
          Reset
        </button>
      </div>
    </div>
  );
}
