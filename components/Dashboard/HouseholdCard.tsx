'use client';

import { useEffect, useState } from 'react';

type Summary = {
  household_id: string;
  name: string;
  my_role: string;
  invite_code: string;
  members: { email: string | null; role: string }[];
  combined: {
    net_worth: number;
    liquid_capital: number;
    accounts_counted: number;
  };
};

export function HouseholdCard({
  onOpenSettings,
  refreshKey = 0,
}: {
  onOpenSettings?: () => void;
  refreshKey?: number;
}) {
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/household');
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!cancelled) setHint(data.migration_hint || null);
          return;
        }
        if (!cancelled) {
          setSummaries(data.summaries || []);
          setHint(data.migration_hint || null);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (summaries.length === 0 && !hint) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Household</h3>
        <p className="text-xs text-zinc-500 leading-relaxed">
          Share a combined Balance Sheet with a spouse. Create or join under Configure Targets →
          Household.
        </p>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold"
          >
            Open Household settings →
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Household</h3>
      {hint && <p className="text-[11px] text-amber-400/90">{hint}</p>}
      {summaries.map((s) => (
        <div key={s.household_id} className="space-y-1">
          <div className="flex justify-between gap-2">
            <p className="text-sm font-medium text-zinc-100">{s.name}</p>
            <p className="text-[10px] text-zinc-500 uppercase">{s.my_role}</p>
          </div>
          <p className="text-lg font-mono text-emerald-400">
            ${s.combined.net_worth.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            <span className="text-[10px] text-zinc-500 ml-2">combined NW</span>
          </p>
          <p className="text-[11px] text-zinc-500 font-mono">
            {s.members.length} members · {s.combined.accounts_counted} accounts · liquid $
            {s.combined.liquid_capital.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          {s.my_role === 'owner' && (
            <p className="text-[10px] font-mono text-zinc-600">invite {s.invite_code}</p>
          )}
        </div>
      ))}
      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold"
        >
          Manage household →
        </button>
      )}
    </div>
  );
}
