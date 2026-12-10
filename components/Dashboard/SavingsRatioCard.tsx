'use client';

export interface SavingsRatioPayload {
  window_days: number;
  net_inflow: number;
  operational_outflow: number;
  monthly_savings: number;
  monthly_savings_rate_pct: number | null;
  annualized_savings: number;
}

function interpretRatio(data: SavingsRatioPayload): {
  headline: string;
  detail: string;
  tone: 'good' | 'ok' | 'bad' | 'neutral';
} {
  const rate = data.monthly_savings_rate_pct;
  const inflow = data.net_inflow;
  const surplus = data.monthly_savings;

  if (rate == null || inflow <= 0) {
    return {
      tone: 'neutral',
      headline: 'Need more paycheck data',
      detail:
        'Savings ratio is surplus ÷ net inflow over this window. Sync income (negative Plaid amounts) so we can score the period.',
    };
  }

  if (rate >= 20) {
    return {
      tone: 'good',
      headline: 'Strong — at or above a solid target',
      detail: `You kept about ${rate.toFixed(0)}% of inflow after living costs (survival + lifestyle). Many planners treat ~20%+ as healthy when debt is controlled. Annualized surplus ≈ $${Math.round(
        data.annualized_savings
      ).toLocaleString('en-US')}.`,
    };
  }

  if (rate >= 10) {
    return {
      tone: 'ok',
      headline: 'Okay — room to climb',
      detail: `About ${rate.toFixed(0)}% saved this window. Positive, but below the common 20% stretch goal. Cutting repeat creep (subscriptions, dining) usually moves this faster than hunting survival bills.`,
    };
  }

  if (rate >= 0) {
    return {
      tone: 'ok',
      headline: 'Thin cushion',
      detail: `Only ${rate.toFixed(0)}% of inflow stuck as surplus ($${Math.round(surplus).toLocaleString('en-US')} in ${data.window_days}d). You’re not going backward, but a job loss or car repair would hurt. Prioritize leak cuts before raising the Survival Floor target.`,
    };
  }

  return {
    tone: 'bad',
    headline: 'Spending above inflow',
    detail: `Outflows beat income by about $${Math.abs(Math.round(surplus)).toLocaleString('en-US')} this window (${rate.toFixed(0)}%). That can be timing (bonus lag, one-offs) — dispute one-offs in Category Burn — or a true burn problem. Fix the sign before trusting FI/RE projections.`,
  };
}

export function SavingsRatioCard({ data }: { data: SavingsRatioPayload | null }) {
  if (!data) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
          Savings ratio
        </h3>
        <p className="text-xs text-zinc-500 mt-2">Sync transactions to compute trailing savings.</p>
      </div>
    );
  }

  const rate = data.monthly_savings_rate_pct;
  const rateColor =
    rate == null ? 'text-zinc-300' : rate >= 20 ? 'text-emerald-400' : rate >= 0 ? 'text-amber-400' : 'text-rose-400';
  const take = interpretRatio(data);
  const takeColor =
    take.tone === 'good'
      ? 'border-emerald-900/50 bg-emerald-950/20 text-emerald-100/90'
      : take.tone === 'bad'
        ? 'border-rose-900/50 bg-rose-950/20 text-rose-100/90'
        : take.tone === 'ok'
          ? 'border-amber-900/40 bg-amber-950/15 text-amber-100/90'
          : 'border-zinc-800 bg-zinc-950/40 text-zinc-400';

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
        Savings ratio ({data.window_days}d)
      </h3>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        Share of <span className="text-zinc-400">net inflow</span> left after survival + lifestyle
        spending (transfers excluded). Not investment advice — a trailing cash discipline score.
      </p>
      <div className="flex justify-between items-baseline">
        <span className={`text-2xl font-bold ${rateColor}`}>
          {rate == null ? 'n/a' : `${rate.toFixed(1)}%`}
        </span>
        <span className="text-xs text-zinc-500">of net inflow</span>
      </div>
      <div className="space-y-1 text-xs text-zinc-400">
        <div className="flex justify-between">
          <span>Net inflow</span>
          <span className="font-mono">${data.net_inflow.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
        </div>
        <div className="flex justify-between">
          <span>Lifestyle outflow</span>
          <span className="font-mono">${data.operational_outflow.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
        </div>
        <div className="flex justify-between">
          <span>Period surplus</span>
          <span className={`font-mono ${data.monthly_savings >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            ${data.monthly_savings.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </span>
        </div>
        <div className="flex justify-between pt-1 border-t border-zinc-800">
          <span>Annualized</span>
          <span className="font-mono">
            ${data.annualized_savings.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </span>
        </div>
      </div>

      <div className={`rounded-lg border p-3 space-y-1 ${takeColor}`}>
        <p className="text-[11px] font-semibold uppercase tracking-wider opacity-80">For you</p>
        <p className="text-sm font-medium text-zinc-100">{take.headline}</p>
        <p className="text-[11px] leading-relaxed opacity-90">{take.detail}</p>
        <p className="text-[10px] text-zinc-500 pt-1">
          Rule of thumb: &lt;0% fix burn · 0–10% thin · 10–20% building · 20%+ strong (context matters).
        </p>
      </div>
    </div>
  );
}
