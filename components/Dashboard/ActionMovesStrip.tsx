'use client';

import React from 'react';
import { InfoTip } from '@/components/Dashboard/MetricExplain';
import { PlaidReconnectButton, type ReauthItem } from '@/components/PlaidReconnectButton';
import type { PayoffAdviceResult } from '@/lib/analytics/payoff-advice';
import type { LoanPaymentPrompt } from '@/lib/analytics/manual-loan';

export interface DashboardFreshness {
  computed_at: string;
  latest_transaction_date: string | null;
  latest_paystub_date: string | null;
  latest_plaid_sync_at?: string | null;
  institution_ytd_as_of: string | null;
  institution_ytd_source: string | null;
}

interface ActionMove {
  id: string;
  kicker: string;
  infoTitle: string;
  infoBody: string;
  title: string;
  detail: string;
  tone: 'good' | 'warn' | 'info';
  ctaLabel?: string;
  onCta?: () => void;
}

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(`${iso.slice(0, 10)}T12:00:00`).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
}

function formatMoney(n: number): string {
  return `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
}

export default function ActionMovesStrip({
  liquidCapital,
  baselineTelemetry,
  freshness,
  pendingCorrelations,
  reauthItems = [],
  payoffAdvice,
  loanPaymentPrompts = [],
  onReauthSuccess,
  onOpenSettings,
  onJumpToBaseline,
  onOpenBalanceSheet,
}: {
  liquidCapital: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baselineTelemetry: any;
  freshness: DashboardFreshness | null;
  pendingCorrelations: number;
  reauthItems?: ReauthItem[];
  payoffAdvice?: PayoffAdviceResult | null;
  loanPaymentPrompts?: LoanPaymentPrompt[];
  onReauthSuccess?: (itemId: string) => void;
  onOpenSettings: () => void;
  onJumpToBaseline: () => void;
  onOpenBalanceSheet?: () => void;
}) {
  if (!baselineTelemetry) return null;

  const moves: ActionMove[] = [];
  const openLoanPrompts = loanPaymentPrompts.filter((prompt) =>
    ['needs_due_day', 'due', 'overdue'].includes(prompt.status)
  );
  if (openLoanPrompts.length > 0) {
    const first = openLoanPrompts[0];
    moves.push({
      id: 'loan-verify',
      kicker: 'Loan payment',
      infoTitle: 'Offline loan verification',
      infoBody:
        'On the due day we look for the checking debit that matches this installment, then ask you to confirm it posted so the live balance and payoff tracker stay honest.',
      title:
        first.status === 'needs_due_day'
          ? `Set the due day for ${first.account_name}`
          : `Verify ${first.account_name} payment`,
      detail:
        first.status === 'needs_due_day'
          ? 'Add the monthly due day and payment amount so we can match the debit and keep daily interest current.'
          : first.match
            ? `A $${first.match.amount.toFixed(0)} debit to ${first.match.label} posted on ${first.match.date}. Confirm it paid this loan.`
            : `$${first.payment_amount.toFixed(0)} was due ${first.due_date}. Confirm the payment or snooze until tomorrow.`,
      tone: first.status === 'overdue' ? 'warn' : 'info',
      ctaLabel: 'Open balance sheet',
      onCta: onOpenBalanceSheet,
    });
  }

  // Move 1: Survival Floor
  const floor = Number(baselineTelemetry.survival_matrix?.required_emergency_floor || 0);
  if (floor > 0) {
    const gap = floor - liquidCapital;
    if (gap <= 0) {
      moves.push({
        id: 'survival',
        kicker: '1 · Survival Floor',
        infoTitle: 'Survival Floor',
        infoBody:
          'Your bare-minimum monthly survival expenses multiplied by your target emergency months (usually 3–6). Compared against liquid checking/savings balances.',
        title: 'Emergency floor funded',
        detail: `Liquid cash covers your ${baselineTelemetry.survival_matrix?.target_months || 6}-month target (${formatMoney(floor)}) with ${formatMoney(-gap)} buffer.`,
        tone: 'good',
        ctaLabel: 'Review floor',
        onCta: onJumpToBaseline,
      });
    } else {
      moves.push({
        id: 'survival',
        kicker: '1 · Survival Floor',
        infoTitle: 'Survival Floor',
        infoBody:
          'Your bare-minimum monthly survival expenses multiplied by your target emergency months (usually 3–6). Compared against liquid checking/savings balances.',
        title: `Build ${formatMoney(gap)} liquid buffer`,
        detail: `Checking/savings (${formatMoney(liquidCapital)}) sit below your ${formatMoney(floor)} target. Dispute any mislabeled creep first.`,
        tone: 'warn',
        ctaLabel: 'Inspect floor',
        onCta: onJumpToBaseline,
      });
    }
  }

  // Move 2: Wealth Quota & IRS Cap
  const wq = baselineTelemetry.wealth_quota;
  const nextSteps = baselineTelemetry.wealth_quota_next_steps;
  if (wq) {
    const remMo = Number(wq.remaining_monthly_requirement || 0);
    if (nextSteps?.quota_exceeds_401k_cap && nextSteps?.projected_401k_max_date) {
      moves.push({
        id: 'quota',
        kicker: '2 · Wealth Quota',
        infoTitle: '20% Wealth Quota & IRS Caps',
        infoBody:
          'Tracks whether you invest at least 20% of gross income across employee 401(k) deferrals, employer match, and HSA—and tells you where to redirect money once you hit the annual IRS 401(k) cap.',
        title: `Redirect ~${formatMoney(nextSteps.monthly_redirect_after_max)}/mo after 401(k) cap`,
        detail: `401(k) projects full around ${nextSteps.projected_401k_max_date}. Next vehicle: ${nextSteps.next_vehicle_label}.`,
        tone: 'info',
        ctaLabel: 'Quota details',
        onCta: onJumpToBaseline,
      });
    } else if (remMo <= 0) {
      moves.push({
        id: 'quota',
        kicker: '2 · Wealth Quota',
        infoTitle: '20% Wealth Quota & IRS Caps',
        infoBody:
          'Tracks whether you invest at least 20% of gross income across employee 401(k) deferrals, employer match, and HSA—and tells you where to redirect money once you hit the annual IRS 401(k) cap.',
        title: '20% wealth rule hit',
        detail: `Paycheck deferrals + match cover your ${formatMoney(Number(wq.gross_target || 0))} annual target. Deploy surplus to debt or taxable.`,
        tone: 'good',
        ctaLabel: 'Quota details',
        onCta: onJumpToBaseline,
      });
    } else {
      moves.push({
        id: 'quota',
        kicker: '2 · Wealth Quota',
        infoTitle: '20% Wealth Quota & IRS Caps',
        infoBody:
          'Tracks whether you invest at least 20% of gross income across employee 401(k) deferrals, employer match, and HSA—and tells you where to redirect money once you hit the annual IRS 401(k) cap.',
        title: `Deploy ${formatMoney(remMo)}/mo toward 20% rule`,
        detail: `Still short of your ${formatMoney(Number(wq.gross_target || 0))} annual wealth target. Boost deferrals or automate monthly brokerage buys.`,
        tone: 'warn',
        ctaLabel: 'Update YTD',
        onCta: onOpenSettings,
      });
    }
  }

  // Move 3: Tax Break-Even (or housekeeping if paystub missing/stale)
  const tax = baselineTelemetry.tax_break_even;
  const stubAge = daysSince(freshness?.latest_paystub_date);
  if (tax && Number(tax.liability_annual || 0) > 0) {
    const gap = Number(tax.gap_to_break_even || 0);
    const extra = Number(tax.extra_per_paycheck || 0);
    if (gap > 250 && extra > 0) {
      moves.push({
        id: 'tax',
        kicker: `3 · Tax Break-Even (${tax.tax_year})`,
        infoTitle: 'Year-End Tax Break-Even',
        infoBody:
          'Estimates your full-year federal, state, and local income tax liability vs. projected paycheck withholding so you avoid a surprise tax bill or underpayment penalty.',
        title: `Add ~${formatMoney(extra)}/paycheck withholding`,
        detail: `Projected EOY shortfall is ~${formatMoney(gap)} across ${tax.periods_remaining_est} remaining paychecks.`,
        tone: 'warn',
        ctaLabel: 'Tax settings',
        onCta: onOpenSettings,
      });
    } else {
      moves.push({
        id: 'tax',
        kicker: `3 · Tax Break-Even (${tax.tax_year})`,
        infoTitle: 'Year-End Tax Break-Even',
        infoBody:
          'Estimates your full-year federal, state, and local income tax liability vs. projected paycheck withholding so you avoid a surprise tax bill or underpayment penalty.',
        title: 'Withholding on track to break even',
        detail: `Projected EOY withholding (~${formatMoney(Number(tax.withheld_projected_eoy || 0))}) covers estimated liability (~${formatMoney(Number(tax.liability_annual || 0))}).`,
        tone: 'good',
        ctaLabel: 'Tax details',
        onCta: onJumpToBaseline,
      });
    }
  } else {
    moves.push({
      id: 'tax',
      kicker: '3 · Payroll Telemetry',
      infoTitle: 'Payroll Telemetry',
      infoBody:
        'Upload a recent W-2 paystub in Settings so the engine can read your 401(k) deferrals, employer match, HSA, and tax withholding automatically.',
      title: 'Upload a recent paystub',
      detail: 'Unlocks automatic 401(k)/match run-rate, IRS cap date projection, and year-end tax break-even math.',
      tone: 'info',
      ctaLabel: 'Open Settings',
      onCta: onOpenSettings,
    });
  }

  const housekeeping: string[] = [];
  if (pendingCorrelations > 0) {
    housekeeping.push(
      `${pendingCorrelations} refund/credit match${pendingCorrelations === 1 ? '' : 'es'} awaiting confirmation`
    );
  }
  if (stubAge != null && stubAge > 35) {
    housekeeping.push(`Latest paystub is ${stubAge}d old`);
  }
  if (freshness?.latest_transaction_date) {
    housekeeping.push(`Latest tx: ${freshness.latest_transaction_date}`);
  }
  if (freshness?.latest_plaid_sync_at) {
    housekeeping.push(`Bank sync: ${freshness.latest_plaid_sync_at.slice(0, 10)}`);
  }

  const toneStyle: Record<ActionMove['tone'], string> = {
    good: 'border-emerald-900/70 bg-emerald-950/20',
    warn: 'border-amber-900/70 bg-amber-950/20',
    info: 'border-indigo-900/70 bg-indigo-950/20',
  };

  const dotStyle: Record<ActionMove['tone'], string> = {
    good: 'bg-emerald-400',
    warn: 'bg-amber-400',
    info: 'bg-indigo-400',
  };

  return (
    <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-white uppercase">
            This Month&apos;s 3 Moves
          </h2>
          <InfoTip
            title="This Month's 3 Moves"
            body="Your highest-leverage actions right now, synthesized from your Survival Floor, 20% Wealth Quota, and Year-End Tax Break-Even. Click any (i) icon to see how a card is calculated."
          />
        </div>
        {(housekeeping.length > 0 || reauthItems.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
            {reauthItems.map((item) => (
              <span
                key={item.item_id}
                className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-amber-950/50 border border-amber-700/60 text-amber-200 font-mono text-[10px]"
              >
                <span>
                  {item.institution_name || `Bank ${item.item_id.slice(0, 6)}`} needs reconnect
                </span>
                <PlaidReconnectButton
                  itemId={item.item_id}
                  institutionName={item.institution_name}
                  onSuccess={() => onReauthSuccess?.(item.item_id)}
                />
              </span>
            ))}
            {housekeeping.map((item) => (
              <span
                key={item}
                className="px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 font-mono text-[10px]"
              >
                {item}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className={`grid grid-cols-1 gap-4 ${moves.length > 3 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'}`}>
        {moves.map((m, idx) => (
          <div
            key={m.id}
            className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${toneStyle[m.tone]}`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${dotStyle[m.tone]}`} />
                  <span>{m.kicker}</span>
                </span>
                <InfoTip
                  title={m.infoTitle}
                  body={m.infoBody}
                  align={idx === moves.length - 1 ? 'right' : 'left'}
                />
              </div>
              <p className="text-sm font-semibold text-zinc-100 leading-snug">{m.title}</p>
              <p className="text-xs text-zinc-400 leading-relaxed">{m.detail}</p>
            </div>
            {m.ctaLabel && m.onCta && (
              <button
                type="button"
                onClick={m.onCta}
                className="self-start text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
              >
                {m.ctaLabel} →
              </button>
            )}
          </div>
        ))}
      </div>

      {payoffAdvice && payoffAdvice.total_freed_monthly > 0 && payoffAdvice.primary && (
        <div className="rounded-lg border border-emerald-800/60 bg-emerald-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
              Payoff Win · +${Math.round(payoffAdvice.total_freed_monthly).toLocaleString('en-US')}/mo Freed ({payoffAdvice.paid_off_names.join(', ')})
            </p>
            <p className="text-xs font-semibold text-zinc-100">{payoffAdvice.primary.title}</p>
            <p className="text-[11px] text-zinc-400">{payoffAdvice.primary.detail}</p>
          </div>
          {onOpenBalanceSheet && (
            <button
              type="button"
              onClick={onOpenBalanceSheet}
              className="shrink-0 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2 self-start sm:self-center"
            >
              View payoffs →
            </button>
          )}
        </div>
      )}
    </section>
  );
}
