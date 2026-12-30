'use client';

import React from 'react';
import { MetricExplain, ContributorList } from '@/components/Dashboard/MetricExplain';
import type { DashboardFreshness } from '@/components/Dashboard/ActionMovesStrip';
import { downloadCsv, rowsToCsv, stampFilename } from '@/lib/format/csv';

interface SinkingFundSummary {
  id?: string | number;
  fund_name?: string | null;
  target_amount: number | string | null;
  recurring_schedule?: string | null;
}

export default function BaselineMatrixSection({
  baselineTelemetry,
  liquidCapital,
  sinkingFunds,
  freshness,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baselineTelemetry: any;
  liquidCapital: number;
  sinkingFunds: SinkingFundSummary[];
  freshness: DashboardFreshness | null;
}) {
  return (
    <section
      id="baseline-matrix"
      className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Baseline Freeze &amp; Wealth Matrix</h2>
        {freshness && (
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-zinc-500">
            {freshness.latest_paystub_date && (
              <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                Paystub: {freshness.latest_paystub_date}
              </span>
            )}
            {freshness.institution_ytd_as_of && (
              <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-emerald-400/90">
                {freshness.institution_ytd_source || 'Institution'} YTD: {freshness.institution_ytd_as_of}
              </span>
            )}
          </div>
        )}
      </div>

      {!baselineTelemetry ? (
        <div className="border border-dashed border-zinc-800 rounded-xl p-8 text-center text-zinc-500 text-sm animate-pulse">
          Ingesting dynamic telemetry...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 1. 20% Wealth Quota */}
          <div className="space-y-3 p-5 bg-zinc-950 border border-zinc-800 rounded-lg">
            <h3 className="text-sm font-semibold text-indigo-400 uppercase tracking-wider">
              20% Wealth Quota
            </h3>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Aim for <span className="text-zinc-300">20% of gross</span> into wealth. Credited
              includes employee deferrals, employer match, and HSA — preferring Fidelity/Vanguard
              YTD when set.
            </p>
            <div className="flex justify-between items-baseline">
              <span className="text-2xl font-bold text-white">
                $
                {Number(baselineTelemetry.wealth_quota.remaining_monthly_requirement).toLocaleString(
                  'en-US',
                  { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                )}
              </span>
              <span className="text-xs text-zinc-500">Remaining Mo. Target</span>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-zinc-400">
                <span>
                  Gross Target (20% of $
                  {Number(baselineTelemetry.wealth_quota_meta?.gross_annual || 0).toLocaleString(
                    'en-US',
                    { maximumFractionDigits: 0 }
                  )}
                  ):
                </span>
                <span>
                  $
                  {Number(baselineTelemetry.wealth_quota.gross_target).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
              {baselineTelemetry.wealth_quota_limits?.employee_401k_cap != null && (
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>
                    IRS employee 401(k) max ({baselineTelemetry.wealth_quota_limits.tax_year}):
                  </span>
                  <span>
                    $
                    {Number(baselineTelemetry.wealth_quota_limits.employee_401k_cap).toLocaleString(
                      'en-US',
                      { maximumFractionDigits: 0 }
                    )}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs text-zinc-400">
                <span>Upstream Credited:</span>
                <span className="text-emerald-400">
                  $
                  {Number(baselineTelemetry.wealth_quota.upstream_credited).toLocaleString(
                    'en-US',
                    { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                  )}
                </span>
              </div>
              {(baselineTelemetry.wealth_quota.employee_credited != null ||
                baselineTelemetry.wealth_quota.employer_credited != null) && (
                <div className="flex justify-between text-[10px] text-zinc-500 pl-1">
                  <span>
                    You $
                    {Number(baselineTelemetry.wealth_quota.employee_credited || 0).toLocaleString(
                      'en-US',
                      { maximumFractionDigits: 0 }
                    )}
                    {' · '}
                    Match $
                    {Number(baselineTelemetry.wealth_quota.employer_credited || 0).toLocaleString(
                      'en-US',
                      { maximumFractionDigits: 0 }
                    )}
                    {Number(baselineTelemetry.wealth_quota.hsa_credited || 0) > 0
                      ? ` · HSA $${Number(baselineTelemetry.wealth_quota.hsa_credited).toLocaleString(
                          'en-US',
                          { maximumFractionDigits: 0 }
                        )}`
                      : ''}
                  </span>
                  <span>
                    {baselineTelemetry.wealth_quota.credited_source === 'institution_ytd'
                      ? baselineTelemetry.wealth_quota.institution_source || 'Institution YTD'
                      : baselineTelemetry.wealth_quota.credited_source === 'paystub_ytd'
                        ? 'Paystub YTD'
                        : 'Paystub run-rate'}
                  </span>
                </div>
              )}
              {baselineTelemetry.wealth_quota_meta?.progress_pct != null && (
                <div className="pt-2">
                  <div className="flex justify-between text-[10px] text-zinc-500 mb-1">
                    <span>
                      {baselineTelemetry.wealth_quota.credited_source === 'institution_ytd' ||
                      baselineTelemetry.wealth_quota.credited_source === 'paystub_ytd'
                        ? 'Quota progress (vs institution YTD)'
                        : 'Quota progress (paycheck + match run-rate)'}
                    </span>
                    <span>
                      {Number(baselineTelemetry.wealth_quota_meta.progress_pct).toFixed(0)}%
                    </span>
                  </div>
                  <div className="w-full bg-zinc-800 rounded-full h-1.5">
                    <div
                      className="h-1.5 rounded-full bg-indigo-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Number(baselineTelemetry.wealth_quota_meta.progress_pct) || 0
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {baselineTelemetry.wealth_quota_limits?.employee_401k_cap != null && (
                <div className="pt-2">
                  <div className="flex justify-between text-[10px] text-zinc-500 mb-1">
                    <span>Employee 401(k) vs IRS cap (match excluded)</span>
                    <span>
                      {Number(
                        baselineTelemetry.wealth_quota_limits.employee_401k_progress_pct || 0
                      ).toFixed(0)}
                      %
                    </span>
                  </div>
                  <div className="w-full bg-zinc-800 rounded-full h-1.5">
                    <div
                      className="h-1.5 rounded-full bg-emerald-600"
                      style={{
                        width: `${Math.min(
                          100,
                          Number(
                            baselineTelemetry.wealth_quota_limits.employee_401k_progress_pct
                          ) || 0
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
            <MetricExplain
              tone={
                Number(baselineTelemetry.wealth_quota.remaining_monthly_requirement) <= 0
                  ? 'good'
                  : baselineTelemetry.wealth_quota_next_steps?.quota_exceeds_401k_cap
                    ? 'ok'
                    : Number(baselineTelemetry.wealth_quota_meta?.progress_pct || 0) >= 50
                      ? 'ok'
                      : 'neutral'
              }
              headline={
                baselineTelemetry.wealth_quota_next_steps?.headline ||
                (Number(baselineTelemetry.wealth_quota.remaining_monthly_requirement) <= 0
                  ? 'Quota maximized via paycheck + match'
                  : 'Still have room under the 20% rule')
              }
              body={
                baselineTelemetry.wealth_quota_next_steps?.body ||
                (Number(baselineTelemetry.wealth_quota.remaining_monthly_requirement) <= 0
                  ? '401k/match/HSA already cover 20% of gross. Next levers: crush high-interest debt or taxable brokerage — not more quota math.'
                  : `About $${Number(
                      baselineTelemetry.wealth_quota.remaining_monthly_requirement
                    ).toLocaleString('en-US', {
                      maximumFractionDigits: 0,
                    })}/mo still needs investing (or higher deferrals) to hit 20% of gross.`)
              }
            />
          </div>

          {/* 2. Tax Break-Even */}
          {baselineTelemetry.tax_break_even && (
            <div className="space-y-3 p-5 bg-zinc-950 border border-zinc-800 rounded-lg">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-sky-400 uppercase tracking-wider">
                  Tax Break-Even ({baselineTelemetry.tax_break_even.tax_year})
                </h3>
                {baselineTelemetry.tax_break_even.using_ytd && (
                  <span className="px-2 py-0.5 rounded bg-emerald-950/50 border border-emerald-800/60 text-[10px] font-mono text-emerald-300">
                    Paystub YTD
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Estimated liability vs paycheck withholding so you can aim to break even by
                year-end. Local wage tax uses city/ZIP when curated.
              </p>
              <div className="flex justify-between items-baseline">
                <span className="text-2xl font-bold text-white">
                  {Number(baselineTelemetry.tax_break_even.gap_to_break_even) > 0 ? '+' : ''}$
                  {Number(baselineTelemetry.tax_break_even.gap_to_break_even).toLocaleString(
                    'en-US',
                    { minimumFractionDigits: 0, maximumFractionDigits: 0 }
                  )}
                </span>
                <span className="text-xs text-zinc-500">
                  {Number(baselineTelemetry.tax_break_even.gap_to_break_even) > 0
                    ? 'Shortfall (EOY)'
                    : 'Surplus / on track'}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>
                    Est. liability (fed
                    {baselineTelemetry.tax_break_even.state_modeled ? '+state' : ''}
                    {baselineTelemetry.tax_break_even.local_modeled ? '+local' : ''}):
                  </span>
                  <span>
                    $
                    {Number(baselineTelemetry.tax_break_even.liability_annual).toLocaleString(
                      'en-US',
                      { maximumFractionDigits: 0 }
                    )}
                  </span>
                </div>
                {baselineTelemetry.tax_break_even.local_modeled && (
                  <div className="flex justify-between text-[10px] text-zinc-500 pl-1">
                    <span>Local</span>
                    <span>
                      $
                      {Number(
                        baselineTelemetry.tax_break_even.local_liability || 0
                      ).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      {baselineTelemetry.tax_break_even.local_note
                        ? ` · ${baselineTelemetry.tax_break_even.local_note}`
                        : ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>Withheld (projected EOY):</span>
                  <span>
                    $
                    {Number(
                      baselineTelemetry.tax_break_even.withheld_projected_eoy
                    ).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </span>
                </div>
                {Number(baselineTelemetry.tax_break_even.extra_per_paycheck) > 0 && (
                  <div className="flex justify-between text-xs text-amber-300/90">
                    <span>Extra per remaining paycheck:</span>
                    <span>
                      $
                      {Number(baselineTelemetry.tax_break_even.extra_per_paycheck).toLocaleString(
                        'en-US',
                        { maximumFractionDigits: 0 }
                      )}
                    </span>
                  </div>
                )}
                {baselineTelemetry.tax_break_even.safe_harbor_target != null && (
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>Safe-harbor target</span>
                    <span>
                      $
                      {Number(baselineTelemetry.tax_break_even.safe_harbor_target).toLocaleString(
                        'en-US',
                        { maximumFractionDigits: 0 }
                      )}
                      {baselineTelemetry.tax_break_even.safe_harbor_met_projected
                        ? ' · on pace'
                        : ' · behind'}
                    </span>
                  </div>
                )}
                <p className="text-[10px] text-zinc-600 pt-1">
                  {baselineTelemetry.tax_break_even.marginal_bracket_pct}% marginal · taxable ~$
                  {Number(baselineTelemetry.tax_break_even.taxable_income_est).toLocaleString(
                    'en-US',
                    { maximumFractionDigits: 0 }
                  )}
                  {baselineTelemetry.tax_break_even.state_note
                    ? ` · ${baselineTelemetry.tax_break_even.state_note}`
                    : ''}
                </p>
              </div>
              <MetricExplain
                tone={baselineTelemetry.tax_break_even.on_track ? 'good' : 'ok'}
                headline={baselineTelemetry.tax_break_even.headline}
                body={baselineTelemetry.tax_break_even.body}
              />
            </div>
          )}

          {/* 3. Survival Floor */}
          <div className="space-y-3 p-5 bg-zinc-950 border border-zinc-800 rounded-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-amber-400 uppercase tracking-wider">
                Survival Floor ({baselineTelemetry.survival_matrix.target_months} Mo)
              </h3>
              <button
                type="button"
                onClick={() => {
                  const m = baselineTelemetry.survival_matrix;
                  const merchants = Array.isArray(m.top_merchants) ? m.top_merchants : [];
                  const csv = rowsToCsv(
                    [
                      'section',
                      'label',
                      'amount',
                      'pct',
                      'count',
                      'window_days',
                      'target_months',
                    ],
                    [
                      [
                        'summary',
                        'required_emergency_floor',
                        Number(m.required_emergency_floor || 0).toFixed(2),
                        '',
                        '',
                        m.window_days || '',
                        m.target_months || '',
                      ],
                      [
                        'summary',
                        'monthly_baseline_burn',
                        Number(m.monthly_baseline_burn || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'base_monthly_burn',
                        Number(m.base_monthly_burn || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'monthly_sinking_pad',
                        Number(m.monthly_sinking_pad || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'survival_spend_net',
                        Number(m.survival_spend || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'gross_survival_spend',
                        Number(m.gross_survival_spend || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'credit_netted',
                        Number(m.credit_netted || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      [
                        'summary',
                        'insurance_suppressed',
                        Number(m.insurance_suppressed || 0).toFixed(2),
                        '',
                        '',
                        '',
                        '',
                      ],
                      ...merchants.map(
                        (row: {
                          display_name?: string;
                          amount?: number;
                          pct?: number;
                          count?: number;
                        }) => [
                          'merchant',
                          row.display_name || '',
                          Number(row.amount || 0).toFixed(2),
                          Number(row.pct || 0).toFixed(2),
                          row.count ?? '',
                          '',
                          '',
                        ]
                      ),
                    ]
                  );
                  downloadCsv(stampFilename('survival-floor'), csv);
                }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                Export CSV
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Cash you&apos;d want on hand to cover{' '}
              <span className="text-zinc-300">baseline living costs</span> with no income for{' '}
              {baselineTelemetry.survival_matrix.target_months} months. High savings rate can still
              mean a high floor if rent/utilities/groceries are large. Survival only — groceries in;
              restaurants (Food &amp; drink) out.
            </p>
            <div className="flex justify-between items-baseline">
              <span className="text-2xl font-bold text-white">
                $
                {Number(
                  baselineTelemetry.survival_matrix.required_emergency_floor
                ).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-xs text-zinc-500">Target Cash</span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Window {baselineTelemetry.survival_matrix.window_days || 90}d net survival $
              {Number(baselineTelemetry.survival_matrix.survival_spend || 0).toLocaleString(
                'en-US',
                { maximumFractionDigits: 0 }
              )}
              {' → '}~$
              {Number(
                baselineTelemetry.survival_matrix.base_monthly_burn ||
                  baselineTelemetry.survival_matrix.monthly_baseline_burn ||
                  0
              ).toLocaleString('en-US', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
              /mo base
              {Number(baselineTelemetry.survival_matrix.monthly_sinking_pad || 0) > 0
                ? ` + $${Number(
                    baselineTelemetry.survival_matrix.monthly_sinking_pad
                  ).toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo sinking pad`
                : ''}
              {' = '}~$
              {Number(baselineTelemetry.survival_matrix.monthly_baseline_burn || 0).toLocaleString(
                'en-US',
                { minimumFractionDigits: 0, maximumFractionDigits: 0 }
              )}
              /mo × {baselineTelemetry.survival_matrix.target_months}
            </p>
            {(Number(baselineTelemetry.survival_matrix.credit_netted || 0) > 0 ||
              Number(baselineTelemetry.survival_matrix.insurance_suppressed || 0) > 0) && (
              <p className="text-[10px] text-zinc-500 font-mono leading-relaxed">
                Hygiene:
                {Number(baselineTelemetry.survival_matrix.credit_netted || 0) > 0 && (
                  <>
                    {' '}
                    −$
                    {Number(baselineTelemetry.survival_matrix.credit_netted).toLocaleString(
                      'en-US',
                      { maximumFractionDigits: 0 }
                    )}{' '}
                    credits/refunds netted
                  </>
                )}
                {Number(baselineTelemetry.survival_matrix.insurance_suppressed || 0) > 0 && (
                  <>
                    {Number(baselineTelemetry.survival_matrix.credit_netted || 0) > 0 ? ' ·' : ''}{' '}
                    −$
                    {Number(
                      baselineTelemetry.survival_matrix.insurance_suppressed
                    ).toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                    insurer txs skipped (insurance sinking pad owns that bucket)
                  </>
                )}
              </p>
            )}
            <div className="flex justify-between text-xs text-zinc-400 pt-1">
              <span>Sinking-fund pad:</span>
              <span className="text-amber-300 font-mono">
                $
                {Number(baselineTelemetry.survival_matrix.monthly_sinking_pad || 0).toLocaleString(
                  'en-US',
                  { minimumFractionDigits: 0, maximumFractionDigits: 0 }
                )}
                /mo
                {sinkingFunds.length > 0
                  ? ` · ${sinkingFunds.length} fund${sinkingFunds.length === 1 ? '' : 's'}`
                  : ''}
              </span>
            </div>
            {sinkingFunds.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-zinc-800 pt-2">
                {sinkingFunds.slice(0, 6).map((f, i) => (
                  <li key={f.id ?? i} className="flex justify-between text-[11px] text-zinc-500">
                    <span className="truncate pr-2">{f.fund_name || 'Sinking fund'}</span>
                    <span className="font-mono shrink-0">
                      $
                      {Number(f.target_amount || 0).toLocaleString('en-US', {
                        maximumFractionDigits: 0,
                      })}
                      {f.recurring_schedule ? ` · ${f.recurring_schedule}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <ContributorList
              title="What's inside (monthly share of top survival merchants)"
              rows={
                Array.isArray(baselineTelemetry.survival_matrix.top_merchants)
                  ? baselineTelemetry.survival_matrix.top_merchants
                  : []
              }
              empty="No survival spend in window — or everything was excluded / creep."
            />

            <MetricExplain
              tone={
                liquidCapital >= baselineTelemetry.survival_matrix.required_emergency_floor
                  ? 'good'
                  : 'ok'
              }
              headline={
                liquidCapital >= baselineTelemetry.survival_matrix.required_emergency_floor
                  ? 'Liquid cash covers the floor'
                  : 'Floor above current liquid cash'
              }
              body={
                liquidCapital >= baselineTelemetry.survival_matrix.required_emergency_floor
                  ? 'You could fund the emergency target from liquid accounts today. Keep disputing one-offs in Category Burn so the floor stays honest.'
                  : 'Not automatically “bad” if income is stable — it means the cash buffer target is bigger than checking/savings right now. Cut mislabeled creep via ledger, or build liquid reserves. Strong savings % does not lower this number by itself.'
              }
            />

            <div className="space-y-1 mt-2">
              <div className="flex justify-between text-xs text-zinc-400 mb-1.5">
                <span>Current Liquidity:</span>
                <span
                  className={
                    liquidCapital >= baselineTelemetry.survival_matrix.required_emergency_floor
                      ? 'text-emerald-400 font-semibold'
                      : 'text-rose-400 font-semibold'
                  }
                >
                  ${Number(liquidCapital).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-full bg-zinc-800 rounded-full h-1.5">
                <div
                  className={`h-1.5 rounded-full ${
                    liquidCapital >= baselineTelemetry.survival_matrix.required_emergency_floor
                      ? 'bg-emerald-400'
                      : 'bg-rose-400'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      (liquidCapital /
                        (baselineTelemetry.survival_matrix.required_emergency_floor || 1)) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
