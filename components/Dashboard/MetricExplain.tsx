'use client';

/** Compact education block under dashboard metrics. */
export function MetricExplain({
  headline,
  body,
  tone = 'neutral',
}: {
  headline: string;
  body: string;
  tone?: 'good' | 'ok' | 'bad' | 'neutral';
}) {
  const toneClass =
    tone === 'good'
      ? 'border-emerald-900/50 bg-emerald-950/20'
      : tone === 'bad'
        ? 'border-rose-900/50 bg-rose-950/20'
        : tone === 'ok'
          ? 'border-amber-900/40 bg-amber-950/15'
          : 'border-zinc-800 bg-zinc-950/50';

  return (
    <div className={`rounded-lg border p-3 space-y-1 ${toneClass}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">What this means</p>
      <p className="text-sm font-medium text-zinc-100">{headline}</p>
      <p className="text-[11px] leading-relaxed text-zinc-400">{body}</p>
    </div>
  );
}

export function ContributorList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: {
    merchant_key: string;
    display_name: string;
    amount: number;
    pct: number;
    count: number;
    intent?: string;
  }[];
  empty?: string;
}) {
  return (
    <div className="space-y-2 pt-2 border-t border-zinc-800">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{title}</p>
      {rows.length === 0 ? (
        <p className="text-[11px] text-zinc-600">{empty || 'No contributors in this window.'}</p>
      ) : (
        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.merchant_key} className="flex justify-between gap-3 text-[11px]">
              <div className="min-w-0">
                <p className="text-zinc-300 truncate font-medium">{r.display_name}</p>
                <p className="text-[10px] text-zinc-600 font-mono">
                  {r.count}×{r.intent ? ` · ${r.intent}` : ''}
                </p>
              </div>
              <div className="text-right shrink-0 font-mono text-zinc-400">
                <p>${r.amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}</p>
                <p className="text-[10px] text-zinc-600">{r.pct.toFixed(0)}%</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
