'use client';

/**
 * Axis 2 — intent labels + dispute reasons used for Survival Floor / Category Burn.
 */
export function IntentAxisLegend({
  compact = false,
  showDisputes = true,
}: {
  compact?: boolean;
  /** One-off / reimbursed / business / miscategorized (Category Burn drawer actions). */
  showDisputes?: boolean;
}) {
  const intents = [
    {
      key: 'survival',
      label: 'Survival',
      color: 'bg-zinc-400',
      body: 'Baseline living costs: housing, utilities, groceries, fuel, insurance, daycare, required auto/student loan servicers. Feeds Survival Floor.',
    },
    {
      key: 'creep',
      label: 'Creep',
      color: 'bg-rose-500',
      body: 'Discretionary lifestyle: restaurants, shopping, entertainment, travel, streaming / fitness subs (WHOOP, etc.). In Category Burn; not in the floor.',
    },
    {
      key: 'offense',
      label: 'Offense',
      color: 'bg-emerald-500',
      body: 'Capital to assets: investments, 401k, brokerage, voluntary extra principal beyond required minimums. Not emergency burn.',
    },
    {
      key: 'transfer',
      label: 'Transfer',
      color: 'bg-blue-500',
      body: 'Money movement: CC balance payoffs, “To Loan ####”, account sweeps. Ignored as spend (never double-count purchases + payoff).',
    },
  ] as const;

  const disputes = [
    {
      key: 'one_off',
      label: 'One-off',
      body: 'Unusual / non-repeating spend. Excluded from burn and Survival Floor so a wedding gift or ER visit does not inflate the baseline.',
    },
    {
      key: 'reimbursed',
      label: 'Reimbursed',
      body: 'Someone will pay you back (or already did). Treated as non-lifestyle; excluded from burn.',
    },
    {
      key: 'business',
      label: 'Business',
      body: 'Work / business expense, not household burn. Excluded from personal Category Burn and floor.',
    },
    {
      key: 'miscategorized',
      label: 'Recategorize',
      body: 'Force Survival / Creep / Offense / Transfer when AI or Plaid got the intent wrong. Keeps the row in analytics under your label.',
    },
  ] as const;

  return (
    <div
      className={`rounded-lg border border-zinc-800 bg-zinc-950/60 ${compact ? 'p-3' : 'p-4'} space-y-3`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          What these labels mean
        </p>
        <p className="text-[10px] text-zinc-600">
          Housing / utilities / groceries / daycare = survival · Dining / shopping = creep · Card payoff = transfer
        </p>
      </div>
      <ul className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        {intents.map((item) => (
          <li key={item.key} className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${item.color}`} />
              <span className="text-xs font-semibold text-zinc-200">{item.label}</span>
            </div>
            <p className="text-[10px] leading-relaxed text-zinc-500">{item.body}</p>
          </li>
        ))}
      </ul>

      {showDisputes ? (
        <div className="space-y-2 border-t border-zinc-800/80 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Dispute actions (Category Burn ledger)
          </p>
          <ul className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
            {disputes.map((item) => (
              <li key={item.key} className="space-y-1">
                <span className="text-xs font-semibold text-zinc-300">{item.label}</span>
                <p className="text-[10px] leading-relaxed text-zinc-500">{item.body}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
