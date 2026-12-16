'use client';

import { useMemo } from 'react';
import { aggregateCategoryBurn } from '@/lib/analytics/burn-aggregate';
import type { CategoryBucketId } from '@/lib/analytics/category-buckets';
import { computeLiveNetWorth } from '@/lib/analytics/net-worth';
import { ContributorList, MetricExplain } from '@/components/Dashboard/MetricExplain';
import { IntentAxisLegend } from '@/components/Dashboard/IntentAxisLegend';
import { downloadCsv, rowsToCsv, stampFilename } from '@/lib/format/csv';

interface Account {
  id: string;
  account_name: string;
  custom_name?: string | null;
  account_type: string;
  current_balance: number;
  plaid_account_id?: string;
  exclude_from_net_worth?: boolean | null;
}

interface Transaction {
  id: string;
  amount: number;
  category: string | null;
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
  reimbursement_tx_id?: string | null;
}

interface TelemetryGridProps {
  accounts: Account[];
  transactions: Transaction[];
  /** Optional server-precomputed burn (preferred). */
  burnBuckets?: {
    bucketId: CategoryBucketId;
    label: string;
    amount: number;
    dominantIntent: 'survival' | 'creep';
    percentage: number;
  }[];
  burnTotal?: number;
  burnSurvivalTotal?: number;
  burnCreepTotal?: number;
  burnTopMerchants?: {
    merchant_key: string;
    display_name: string;
    amount: number;
    pct: number;
    count: number;
    intent?: string;
  }[];
  onBucketClick?: (bucketId: CategoryBucketId) => void;
}

export function TelemetryGrid({
  accounts,
  transactions,
  burnBuckets,
  burnTotal,
  burnSurvivalTotal,
  burnCreepTotal,
  burnTopMerchants,
  onBucketClick,
}: TelemetryGridProps) {
  const { liquidCapital, revolvingDebt } = computeLiveNetWorth(accounts);
  const netLiquidity = liquidCapital - revolvingDebt;

  const liveSet = useMemo(
    () => new Set(accounts.map((a) => a.plaid_account_id).filter(Boolean) as string[]),
    [accounts]
  );

  const computed = useMemo(
    () => aggregateCategoryBurn(transactions, liveSet, 30),
    [transactions, liveSet]
  );

  const sortedBuckets = burnBuckets && burnBuckets.length > 0 ? burnBuckets : computed.buckets;
  const operationalBurn =
    burnTotal != null && burnTotal >= 0 ? burnTotal : computed.operationalBurn;

  const exportBurnCsv = () => {
    const bucketRows = sortedBuckets.map((b) => [
      b.bucketId,
      b.label,
      b.amount.toFixed(2),
      b.percentage.toFixed(2),
      b.dominantIntent,
    ]);
    const merchantRows = (burnTopMerchants || []).map((m) => [
      'merchant',
      m.display_name,
      m.amount.toFixed(2),
      m.pct.toFixed(2),
      m.intent || '',
      m.count,
    ]);
    const csv = rowsToCsv(
      ['section', 'label', 'amount', 'pct', 'dominant_or_intent', 'count'],
      [
        ...bucketRows.map((r) => ['bucket', r[1], r[2], r[3], r[4], '']),
        [
          'summary',
          'operational_burn_30d',
          operationalBurn.toFixed(2),
          '100',
          '',
          '',
        ],
        [
          'summary',
          'survival_total',
          burnSurvivalTotal != null ? burnSurvivalTotal.toFixed(2) : '',
          '',
          'survival',
          '',
        ],
        [
          'summary',
          'creep_total',
          burnCreepTotal != null ? burnCreepTotal.toFixed(2) : '',
          '',
          'creep',
          '',
        ],
        ...merchantRows,
      ]
    );
    downloadCsv(stampFilename('category-burn'), csv);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Liquid Capital</p>
          <p className="text-2xl font-bold tracking-tight text-emerald-400">
            ${liquidCapital.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Revolving Debt</p>
          <p className="text-2xl font-bold tracking-tight text-rose-400">
            ${revolvingDebt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Net Liquidity</p>
          <p className={`text-2xl font-bold tracking-tight ${netLiquidity >= 0 ? 'text-white' : 'text-rose-400'}`}>
            ${netLiquidity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">30-Day Outflow Burn</p>
          <p className="text-2xl font-bold tracking-tight text-amber-400">
            ${operationalBurn.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-zinc-500">Credits netted · orphans excluded</p>
        </div>
      </div>

      {sortedBuckets.length > 0 && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
          <IntentAxisLegend />
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
                Category Burn Distribution (Trailing 30 Days)
              </h3>
              <button
                type="button"
                onClick={exportBurnCsv}
                className="text-[11px] font-semibold px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                Export CSV
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Gross lifestyle spend this month: <span className="text-zinc-300">survival + creep</span>{' '}
              (transfers / card payments excluded). Gray bars lean survival; rose lean creep. Click a
              bucket → view ledger to exclude one-offs or recategorize. Large totals are normal if rent
              and groceries are high — compare creep share, not just the headline.
            </p>
            {(burnSurvivalTotal != null || burnCreepTotal != null) && (
              <div className="flex flex-wrap gap-3 text-[11px] font-mono text-zinc-400">
                {burnSurvivalTotal != null && (
                  <span>
                    Survival ${burnSurvivalTotal.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </span>
                )}
                {burnCreepTotal != null && (
                  <span className="text-rose-400/90">
                    Creep ${burnCreepTotal.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="space-y-4">
            {sortedBuckets.map(({ bucketId, label, amount, dominantIntent, percentage }) => {
              const barColor = dominantIntent === 'creep' ? 'bg-rose-500' : 'bg-zinc-500';

              return (
                <button
                  key={bucketId}
                  type="button"
                  onClick={() => onBucketClick?.(bucketId)}
                  className="w-full text-left space-y-1.5 group rounded-lg focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500"
                >
                  <div className="flex justify-between text-sm">
                    <span className="font-medium text-zinc-200 group-hover:text-indigo-300 transition">
                      {label}
                      <span className="ml-2 text-[10px] text-zinc-600 group-hover:text-zinc-400">
                        view ledger
                      </span>
                    </span>
                    <span className="font-mono text-zinc-400">
                      ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="w-full bg-zinc-800 h-2 rounded-full overflow-hidden">
                    <div
                      className={`${barColor} h-full rounded-full transition-all duration-300`}
                      style={{ width: `${Math.min(percentage, 100)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {burnTopMerchants && burnTopMerchants.length > 0 && (
            <ContributorList title="What's inside (top burn merchants)" rows={burnTopMerchants} />
          )}

          <MetricExplain
            tone={
              burnCreepTotal != null &&
              burnSurvivalTotal != null &&
              burnCreepTotal > burnSurvivalTotal
                ? 'ok'
                : 'neutral'
            }
            headline={
              burnCreepTotal != null &&
              burnSurvivalTotal != null &&
              burnCreepTotal > burnSurvivalTotal
                ? 'Creep is outpacing survival this window'
                : 'Burn is mostly baseline living cost'
            }
            body="If this looks inflated, open the biggest buckets and mark one-offs / recategorize. Survival Floor uses survival only; this chart includes creep on purpose so lifestyle leak is visible."
          />
        </div>
      )}
    </div>
  );
}
