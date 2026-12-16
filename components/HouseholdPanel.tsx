'use client';

import { useCallback, useEffect, useState } from 'react';

type Membership = {
  role: string;
  joined_at: string;
  household_id: string;
  households:
    | { id: string; name: string; invite_code: string; created_at: string }
    | { id: string; name: string; invite_code: string; created_at: string }[]
    | null;
};

type Summary = {
  household_id: string;
  name: string;
  invite_code: string;
  my_role: string;
  members: { user_id: string; role: string; email: string | null }[];
  combined: {
    liquid_capital: number;
    investment_capital: number;
    revolving_debt: number;
    net_worth: number;
    accounts_counted: number;
  };
};

function houseOf(m: Membership) {
  const h = m.households;
  return Array.isArray(h) ? h[0] : h;
}

/**
 * Create / join / view household — used on Command Center Settings (and Lab).
 */
export function HouseholdPanel({ compact = false }: { compact?: boolean }) {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [name, setName] = useState('');
  const [invite, setInvite] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    const res = await fetch('/api/household');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(data.error || `Load failed (${res.status})`);
      return;
    }
    setMemberships(data.memberships || []);
    setSummaries(data.summaries || []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/household', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Create failed');
      setMsg(`Created “${data.household?.name}”. Invite: ${data.household?.invite_code}`);
      setName('');
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/household', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite_code: invite }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Join failed');
      setMsg(`Joined “${data.household?.name}”.`);
      setInvite('');
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Join failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {!compact && (
        <p className="text-xs text-zinc-400 leading-relaxed">
          Opt-in shared household for you + spouse. Combined Balance Sheet totals below. Personal
          Survival Floor stays yours until you deliberately share workflows. Apply{' '}
          <code className="text-zinc-300">20261126000000_households.sql</code> if this errors.
        </p>
      )}

      {err && (
        <p className="text-xs text-rose-400" role="alert">
          {err}
        </p>
      )}
      {msg && <p className="text-xs text-emerald-400">{msg}</p>}

      {summaries.length > 0 && (
        <div className="space-y-3">
          {summaries.map((s) => (
            <div
              key={s.household_id}
              className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <p className="text-sm font-semibold text-white">{s.name}</p>
                <p className="text-[10px] text-zinc-500 uppercase">{s.my_role}</p>
              </div>
              <p className="text-[11px] font-mono text-zinc-400">
                Combined NW ${s.combined.net_worth.toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                · liquid ${s.combined.liquid_capital.toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                · {s.members.length} members · {s.combined.accounts_counted} accounts
              </p>
              <ul className="text-[11px] text-zinc-500 space-y-0.5">
                {s.members.map((m) => (
                  <li key={m.user_id}>
                    {m.email || m.user_id.slice(0, 8)} · {m.role}
                  </li>
                ))}
              </ul>
              {s.my_role === 'owner' && (
                <p className="text-[11px] font-mono text-amber-200/80">Invite: {s.invite_code}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {summaries.length === 0 && memberships.length > 0 && (
        <ul className="space-y-2 text-sm text-zinc-300">
          {memberships.map((m) => {
            const h = houseOf(m);
            return (
              <li key={m.household_id} className="border-b border-zinc-800 pb-2">
                <span className="font-medium text-white">{h?.name || m.household_id}</span>
                <span className="text-zinc-500"> · {m.role}</span>
                {h?.invite_code && (
                  <p className="text-xs text-zinc-500 font-mono">invite: {h.invite_code}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {memberships.length === 0 && summaries.length === 0 && (
        <p className="text-xs text-zinc-500">No household yet — create one or join with an invite.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
          <p className="text-xs font-semibold text-zinc-300">Create</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Household name"
            className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100"
          />
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void create()}
            className="w-full text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold py-2 rounded-lg"
          >
            Create household
          </button>
        </div>
        <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
          <p className="text-xs font-semibold text-zinc-300">Join</p>
          <input
            value={invite}
            onChange={(e) => setInvite(e.target.value)}
            placeholder="Invite code"
            className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100 font-mono"
          />
          <button
            type="button"
            disabled={busy || !invite.trim()}
            onClick={() => void join()}
            className="w-full text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-zinc-100 font-semibold py-2 rounded-lg"
          >
            Join with code
          </button>
        </div>
      </div>
    </div>
  );
}
