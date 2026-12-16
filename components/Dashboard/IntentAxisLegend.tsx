'use client';

/**
 * Axis 2 — intent labels used for Survival Floor vs Category Burn / overrides.
 */
export function IntentAxisLegend({ compact = false }: { compact?: boolean }) {
  const items = [
    {
      key: 'survival',
      label: 'Survival',
      color: 'bg-zinc-400',
      body: 'Baseline living costs (rent, utilities, groceries, insurance, required phone/internet). Feeds Survival Floor.',
    },
    {
      key: 'creep',
      label: 'Creep',
      color: 'bg-rose-500',
      body: 'Discretionary lifestyle (restaurants / food & drink dining, shopping, entertainment, travel, most subscriptions). In Category Burn; not in the floor.',
    },
    {
      key: 'offense',
      label: 'Offense',
      color: 'bg-emerald-500',
      body: 'Debt payoff / investing moves (e.g. many auto/student loan payments). Not emergency burn.',
    },
    {
      key: 'transfer',
      label: 'Transfer',
      color: 'bg-blue-500',
      body: 'Money moving between your accounts (CC payments, sweeps). Ignored as spend.',
    },
  ] as const;

  return (
    <div
      className={`rounded-lg border border-zinc-800 bg-zinc-950/60 ${compact ? 'p-3' : 'p-4'} space-y-2`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Intent labels (Axis 2)
        </p>
        <p className="text-[10px] text-zinc-600">
          Groceries = survival · Restaurants / Food &amp; drink dining = creep
        </p>
      </div>
      <ul className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        {items.map((item) => (
          <li key={item.key} className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${item.color}`} />
              <span className="text-xs font-semibold text-zinc-200">{item.label}</span>
            </div>
            <p className="text-[10px] leading-relaxed text-zinc-500">{item.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
