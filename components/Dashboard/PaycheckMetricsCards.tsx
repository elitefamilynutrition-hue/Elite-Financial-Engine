'use client';

import type { PaycheckMetrics } from '@/lib/analytics/paycheck-metrics';

function money(n: number): string {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

function rateColor(rate: number | null, goodAt: number, invert = false): string {
  if (rate == null) return 'text-zinc-300';
  if (invert) {
    if (rate <= goodAt) return 'text-emerald-400';
    if (rate <= goodAt + 10) return 'text-amber-400';
    return 'text-rose-400';
  }
  if (rate >= goodAt) return 'text-emerald-400';
  if (rate >= goodAt / 2) return 'text-amber-400';
  return 'text-rose-400';
}

export function TrueSavingsCard({ metrics }: { metrics: PaycheckMetrics | null }) {
  if (!metrics) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
          True savings rate
        </h3>
        <p className="text-xs text-zinc-500 mt-2">
          Confirm a paystub to measure 401(k), Roth, and HSA against gross pay.
        </p>
      </div>
    );
  }

  const rate = metrics.true_savings_rate_pct;
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
        True savings rate
      </h3>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        Employee 401(k) + Roth 401(k) + HSA divided by gross pay on the latest confirmed stub
        {metrics.pay_date ? ` (${metrics.pay_date})` : ''}. Employer match is shown separately.
      </p>
      <div className="flex justify-between items-baseline">
        <span className={`text-2xl font-bold ${rateColor(rate, 20)}`}>
          {rate == null ? 'n/a' : `${rate.toFixed(1)}%`}
        </span>
        <span className="text-xs text-zinc-500">of gross</span>
      </div>
      <div className="space-y-1 text-xs text-zinc-400">
        <div className="flex justify-between">
          <span>Gross pay</span>
          <span className="font-mono">{money(metrics.gross_pay)}</span>
        </div>
        <div className="flex justify-between">
          <span>Payroll saved</span>
          <span className="font-mono text-emerald-400">{money(metrics.payroll_saved)}</span>
        </div>
        <div className="flex justify-between">
          <span>Employer match</span>
          <span className="font-mono">{money(metrics.employer_match)}</span>
        </div>
        <div className="flex justify-between pt-1 border-t border-zinc-800">
          <span>Wealth captured</span>
          <span className="font-mono">
            {metrics.wealth_capture_rate_pct == null
              ? 'n/a'
              : `${metrics.wealth_capture_rate_pct.toFixed(1)}%`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function TaxDragCard({ metrics }: { metrics: PaycheckMetrics | null }) {
  if (!metrics) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
          Tax drag
        </h3>
        <p className="text-xs text-zinc-500 mt-2">
          Confirm a paystub to see federal, state, local, and FICA withholding against gross.
        </p>
      </div>
    );
  }

  const rate = metrics.tax_drag_pct;
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
        Tax drag
      </h3>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        Federal + state + local + FICA/Medicare withheld on the latest confirmed stub, as a share of
        gross pay. This is paycheck drag, not a full-year liability estimate.
      </p>
      <div className="flex justify-between items-baseline">
        <span className={`text-2xl font-bold ${rateColor(rate, 25, true)}`}>
          {rate == null ? 'n/a' : `${rate.toFixed(1)}%`}
        </span>
        <span className="text-xs text-zinc-500">of gross</span>
      </div>
      <div className="space-y-1 text-xs text-zinc-400">
        <div className="flex justify-between">
          <span>Federal</span>
          <span className="font-mono">{money(metrics.federal_tax)}</span>
        </div>
        <div className="flex justify-between">
          <span>State + local</span>
          <span className="font-mono">{money(metrics.state_tax + metrics.local_tax)}</span>
        </div>
        <div className="flex justify-between">
          <span>FICA / Medicare</span>
          <span className="font-mono">{money(metrics.fica_medicare_tax)}</span>
        </div>
        <div className="flex justify-between pt-1 border-t border-zinc-800">
          <span>Total withheld</span>
          <span className="font-mono">{money(metrics.tax_withheld)}</span>
        </div>
      </div>
    </div>
  );
}
