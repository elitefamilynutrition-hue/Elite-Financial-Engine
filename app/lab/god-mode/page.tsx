'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import StatementDropzone from '@/components/lab/StatementDropzone';

type Holding = {
  id: string;
  symbol: string | null;
  name: string | null;
  quantity: number;
  market_value: number;
  cost_basis: number | null;
  source: string;
  as_of: string | null;
};

type Performance = {
  beginning_value: number | null;
  ending_value: number | null;
  employee_contributions: number | null;
  employer_contributions: number | null;
  deposits_ytd: number | null;
  market_change: number | null;
  market_change_ytd: number | null;
  personal_return_pct: number | null;
  cost_basis: number | null;
  unrealized_gain: number | null;
  dividends: number | null;
  period_label: string | null;
};

type Sleeve = {
  role: '401k' | 'long_term';
  account_id: string | null;
  account_name: string | null;
  balance: number;
  holdings: Holding[];
  holdings_source: string;
  holdings_missing: boolean;
  holdings_sum: number;
  balance_mismatch: boolean;
  as_of: string | null;
  stale: boolean;
  performance: Performance | null;
};

type Account = {
  id: string;
  account_name: string;
  custom_name: string | null;
  account_type: string;
  account_subtype: string | null;
  current_balance: number;
  suggested_role: string | null;
  mapped_role: string | null;
  needs_review: boolean;
};

type DraftHolding = {
  symbol: string | null;
  name: string;
  quantity: number | null;
  price: number | null;
  market_value: number;
  cost_basis: number | null;
};

type Policy = {
  role: '401k' | 'long_term';
  equity_pct: number;
  bonds_pct: number;
  cash_pct: number;
  other_pct: number;
  notes: string;
};

type Gap = {
  bucket: string;
  actual_pct: number;
  target_pct: number;
  gap_pct: number;
  outside_band: boolean;
};

type AdvisorSleeve = {
  label: string;
  mapped: boolean;
  holdings_ready: boolean;
  mix: { equity: number; bonds: number; cash: number; other: number } | null;
  mix_scored: boolean;
  gaps: Gap[];
  concentration: { top_label: string | null; top_pct: number };
  roi: { available: boolean; roi_pct: number | null; reason: string };
  contributions: { ytd: number | null; label: string };
  growth: { growth: number | null; label: string };
};

type Rec = { lane: 'do' | 'watch' | 'leave'; text: string };

type Desk = {
  lab_charter: string;
  gemini_configured: boolean;
  accounts: Account[];
  review_accounts: Account[];
  mapped_accounts: Account[];
  sleeves: { '401k': Sleeve; long_term: Sleeve };
  policies: { '401k': Policy; long_term: Policy };
  contribution: {
    ytd_employee: number | null;
    ytd_match: number | null;
    last_pay_date: string | null;
    remaining_401k_room: number | null;
    irs_401k_limit: number | null;
    employee_source: string | null;
    match_source: string | null;
    employee_as_of: string | null;
    match_as_of: string | null;
  };
  advisor: {
    synopsis: string;
    health: { status: string; reasons: string[] };
    combined_value: number;
    sleeves: { '401k': AdvisorSleeve; long_term: AdvisorSleeve };
    compounding: {
      progress_pct: number;
      terminal_projected: number;
      assumed_return_pct: number;
      years_to_retirement: number;
      compounding_crossover_age: number | null;
      projected_12_month_value: number;
      pace_reason: string;
    } | null;
    recommendations: Rec[];
    statement_refresh_needed: boolean;
  };
};

const HEALTH_STYLE: Record<string, string> = {
  healthy: 'border-emerald-800 bg-emerald-950/30 text-emerald-200',
  watch: 'border-amber-800 bg-amber-950/30 text-amber-200',
  needs_data: 'border-amber-800 bg-amber-950/30 text-amber-200',
  off_policy: 'border-rose-800 bg-rose-950/30 text-rose-200',
};

function money(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export default function InvestmentEnginePage() {
  const [data, setData] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [uploadRole, setUploadRole] = useState<'401k' | 'long_term'>('401k');
  const [preview, setPreview] = useState<{
    accountId: string;
    fileName: string;
    as_of: string | null;
    holdings: DraftHolding[];
    performance?: Performance;
    notes?: string;
    warning?: string;
  } | null>(null);
  const [policyDraft, setPolicyDraft] = useState<{ '401k': Policy; long_term: Policy } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/lab/god-mode');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Load failed (${res.status})`);
      const desk = json as Desk;
      setData(desk);
      setPolicyDraft(desk.policies);
      if ((desk.review_accounts || []).length > 0) setMapOpen(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load Investment Engine');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/lab/god-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Action failed (${res.status})`);
      const desk = json as Desk;
      setData(desk);
      setPolicyDraft(desk.policies);
      setMapOpen((desk.review_accounts || []).length > 0);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const uploadStatement = async (accountId: string, file: File) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('statement', file);
      form.set('financial_account_id', accountId);
      const res = await fetch('/api/lab/god-mode/statement', { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Upload failed (${res.status})`);
      const holdings = json.draft?.holdings || [];
      setPreview({
        accountId,
        fileName: json.file_name || file.name,
        as_of: json.draft?.as_of || null,
        holdings:
          holdings.length > 0
            ? holdings.map((row: DraftHolding) => ({
                ...row,
                cost_basis: row.cost_basis ?? null,
              }))
            : [{ symbol: '', name: '', quantity: null, price: null, market_value: 0, cost_basis: null }],
        performance: json.draft?.performance,
        notes: json.draft?.notes,
        warning: json.warning,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const uploadAccountId = useMemo(() => {
    const sleeve = data?.sleeves[uploadRole];
    return sleeve?.account_id || null;
  }, [data, uploadRole]);

  if (loading && !data) {
    return <p className="text-sm text-zinc-500">Loading Investment Engine…</p>;
  }

  const reviewCount = data?.review_accounts?.length || 0;
  const recs = data?.advisor?.recommendations || [];

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · Investment Engine</p>
        <h1 className="text-2xl font-bold text-white">401(k) and Fidelity long-term</h1>
        <p className="text-sm text-amber-200/90 leading-relaxed max-w-3xl border border-amber-900/50 bg-amber-950/30 rounded-lg p-3">
          {data?.lab_charter}{' '}
          Options paper learning:{' '}
          <Link href="/lab/playground" className="underline underline-offset-2 text-amber-100">
            Playground
          </Link>
          .
        </p>
      </div>

      {error && (
        <p className="text-sm text-rose-400 border border-rose-900/50 bg-rose-950/30 rounded-lg p-3" role="alert">
          {error}
        </p>
      )}

      {reviewCount > 0 && (
        <div className="rounded-lg border border-amber-800/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
          {reviewCount} linked account{reviewCount === 1 ? '' : 's'} need a role. Checking, cards, and loans default to
          Ignore. Confirm investment accounts before the desk scores them.
        </div>
      )}

      {data?.advisor.statement_refresh_needed && (
        <div className="rounded-lg border border-indigo-800/60 bg-indigo-950/30 px-4 py-3 text-sm text-indigo-100">
          Re-upload the 401(k) and Fidelity long-term statements so the desk can read employer match, deposits, personal
          return, and cost basis. Paystubs do not print match.
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-3">
        <div className={`rounded-lg border p-4 ${HEALTH_STYLE[data?.advisor.health.status || 'needs_data']}`}>
          <p className="text-[10px] uppercase tracking-wider">Health</p>
          <p className="text-lg font-semibold capitalize">{(data?.advisor.health.status || 'needs_data').replace('_', ' ')}</p>
          <p className="text-xs mt-1 leading-relaxed">{data?.advisor.health.reasons[0]}</p>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">Combined books</p>
          <p className="text-lg font-semibold text-white">{money(data?.advisor.combined_value)}</p>
          <p className="text-xs text-zinc-500 mt-1">Mapped 401(k) + long-term balances</p>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">401(k) YTD</p>
          <p className="text-lg font-semibold text-white">
            {money(
              data?.contribution.ytd_employee == null && data?.contribution.ytd_match == null
                ? null
                : (data?.contribution.ytd_employee || 0) + (data?.contribution.ytd_match || 0)
            )}
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            Employee {money(data?.contribution.ytd_employee)} · match {money(data?.contribution.ytd_match)}
            {data?.contribution.match_source ? ` · ${data.contribution.match_source}` : ''}
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
        <h2 className="text-sm font-semibold text-white">Synopsis</h2>
        <p className="text-sm text-zinc-300 leading-relaxed">{data?.advisor.synopsis}</p>
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <button
          type="button"
          onClick={() => setMapOpen((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div>
            <h2 className="text-sm font-semibold text-white">Map accounts</h2>
            <p className="text-xs text-zinc-500">
              Collapsed after selection. {data?.mapped_accounts?.length || 0} mapped
              {reviewCount ? ` · ${reviewCount} need review` : ''}.
            </p>
          </div>
          <span className="text-xs text-zinc-400">{mapOpen ? 'Hide' : 'Show'}</span>
        </button>
        {mapOpen && (
          <div className="space-y-4">
            {reviewCount > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">Needs review</p>
                {(data?.review_accounts || []).map((account) => (
                  <AccountMapRow key={account.id} account={account} busy={busy} onMap={post} />
                ))}
              </div>
            )}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Mapped</p>
              {(data?.mapped_accounts || []).map((account) => (
                <AccountMapRow key={account.id} account={account} busy={busy} onMap={post} />
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Statement upload</h2>
        <div className="flex flex-wrap gap-2">
          {(['401k', 'long_term'] as const).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setUploadRole(role)}
              className={`text-xs px-3 py-1.5 rounded-md border ${
                uploadRole === role
                  ? 'border-indigo-500 text-indigo-200 bg-indigo-950/40'
                  : 'border-zinc-700 text-zinc-400'
              }`}
            >
              {role === '401k' ? '401(k)' : 'Fidelity long-term'}
            </button>
          ))}
        </div>
        <StatementDropzone
          disabled={busy || !uploadAccountId}
          targetLabel={
            uploadAccountId
              ? data?.sleeves[uploadRole].account_name || uploadRole
              : `Map the ${uploadRole === '401k' ? '401(k)' : 'long-term'} account first`
          }
          onFile={async (file) => {
            if (!uploadAccountId) return;
            await uploadStatement(uploadAccountId, file);
          }}
        />
      </section>

      {preview && (
        <section className="rounded-lg border border-indigo-500/30 bg-zinc-900/60 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-indigo-300">Confirm statement holdings</h2>
          <p className="text-xs text-zinc-400">
            {preview.fileName}
            {preview.as_of ? ` · as of ${preview.as_of}` : ''}. Review every row before saving. Nothing is scored until
            you confirm.
          </p>
          {preview.warning && <p className="text-xs text-amber-300">{preview.warning}</p>}
          {preview.performance && (
            <div className="grid gap-2 sm:grid-cols-3 text-xs text-zinc-300">
              <p>Employee contributions {money(preview.performance.employee_contributions)}</p>
              <p>Employer match {money(preview.performance.employer_contributions)}</p>
              <p>YTD deposits {money(preview.performance.deposits_ytd)}</p>
              <p>
                Return{' '}
                {preview.performance.personal_return_pct == null
                  ? '—'
                  : `${preview.performance.personal_return_pct.toFixed(1)}%`}
              </p>
              <p>Market change {money(preview.performance.market_change_ytd ?? preview.performance.market_change)}</p>
              <p>Cost basis {money(preview.performance.cost_basis)}</p>
            </div>
          )}
          <div className="space-y-2">
            {preview.holdings.map((row, idx) => (
              <div key={`${row.name}-${idx}`} className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                <input
                  value={row.symbol || ''}
                  onChange={(e) =>
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            holdings: p.holdings.map((h, i) =>
                              i === idx ? { ...h, symbol: e.target.value.toUpperCase() } : h
                            ),
                          }
                        : p
                    )
                  }
                  placeholder="Ticker"
                  className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-100"
                />
                <input
                  value={row.name}
                  onChange={(e) =>
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            holdings: p.holdings.map((h, i) =>
                              i === idx ? { ...h, name: e.target.value } : h
                            ),
                          }
                        : p
                    )
                  }
                  placeholder="Fund name"
                  className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-100"
                />
                <input
                  value={row.market_value}
                  onChange={(e) =>
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            holdings: p.holdings.map((h, i) =>
                              i === idx ? { ...h, market_value: Number(e.target.value || 0) } : h
                            ),
                          }
                        : p
                    )
                  }
                  className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-100"
                />
                <input
                  value={row.cost_basis ?? ''}
                  onChange={(e) =>
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            holdings: p.holdings.map((h, i) =>
                              i === idx
                                ? { ...h, cost_basis: e.target.value === '' ? null : Number(e.target.value || 0) }
                                : h
                            ),
                          }
                        : p
                    )
                  }
                  placeholder="Cost basis"
                  className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPreview((p) => (p ? { ...p, holdings: p.holdings.filter((_, i) => i !== idx) } : p))
                  }
                  className="text-rose-300"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setPreview((p) =>
                p
                  ? {
                      ...p,
                      holdings: [
                        ...p.holdings,
                        { symbol: '', name: '', quantity: null, price: null, market_value: 0, cost_basis: null },
                      ],
                    }
                  : p
              )
            }
            className="text-xs text-zinc-300 underline"
          >
            Add a row from the statement
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                void post({
                  action: 'confirm_statement',
                  financial_account_id: preview.accountId,
                  file_name: preview.fileName,
                  draft: {
                    as_of: preview.as_of,
                    holdings: preview.holdings,
                    performance: preview.performance,
                    notes: preview.notes,
                  },
                }).then((ok) => {
                  if (ok) setPreview(null);
                })
              }
              disabled={busy || preview.holdings.every((row) => !(row.market_value > 0) && !row.name)}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg"
            >
              Confirm holdings
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="border border-zinc-700 text-zinc-300 text-sm px-3 py-2 rounded-lg"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        <SleeveCard title="401(k)" sleeve={data?.sleeves['401k']} advisor={data?.advisor.sleeves['401k']} />
        <SleeveCard
          title="Fidelity long-term"
          sleeve={data?.sleeves.long_term}
          advisor={data?.advisor.sleeves.long_term}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <PolicyCard
          title="401(k) policy"
          policy={policyDraft?.['401k']}
          busy={busy}
          onChange={(next) => setPolicyDraft((p) => (p ? { ...p, '401k': next } : p))}
          onSave={() =>
            policyDraft &&
            void post({
              action: 'save_policy',
              ...policyDraft['401k'],
              role: '401k',
            })
          }
        />
        <PolicyCard
          title="Long-term policy"
          policy={policyDraft?.long_term}
          busy={busy}
          onChange={(next) => setPolicyDraft((p) => (p ? { ...p, long_term: next } : p))}
          onSave={() =>
            policyDraft &&
            void post({
              action: 'save_policy',
              ...policyDraft.long_term,
              role: 'long_term',
            })
          }
        />
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Contributions, return, compounding</h2>
        <div className="grid gap-3 md:grid-cols-3 text-sm">
          <div>
            <p className="text-xs text-zinc-500">401(k) contributions</p>
            <p className="text-zinc-200">{money(data?.advisor.sleeves['401k'].contributions.ytd)}</p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves['401k'].contributions.label}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Long-term deposits</p>
            <p className="text-zinc-200">{money(data?.advisor.sleeves.long_term.contributions.ytd)}</p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves.long_term.contributions.label}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">401(k) market-value change</p>
            <p className="text-zinc-200">{money(data?.advisor.sleeves['401k'].growth.growth)}</p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves['401k'].growth.label}</p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2 text-sm">
          <div>
            <p className="text-xs text-zinc-500">401(k) personal return</p>
            <p className="text-zinc-200">
              {data?.advisor.sleeves['401k'].roi.available
                ? `${data.advisor.sleeves['401k'].roi.roi_pct?.toFixed(1)}%`
                : 'Unavailable'}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves['401k'].roi.reason}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Long-term unrealized vs cost</p>
            <p className="text-zinc-200">
              {data?.advisor.sleeves.long_term.roi.available
                ? `${data.advisor.sleeves.long_term.roi.roi_pct?.toFixed(1)}%`
                : 'Unavailable'}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves.long_term.roi.reason}</p>
            <p className="text-[11px] text-zinc-500 mt-1">{data?.advisor.sleeves.long_term.growth.label}</p>
          </div>
        </div>
        {data?.advisor.compounding ? (
          <div className="rounded-md border border-zinc-800 p-3 space-y-1 text-sm">
            <p className="text-zinc-200">
              12-month projection {money(data.advisor.compounding.projected_12_month_value)} at{' '}
              {data.advisor.compounding.assumed_return_pct}% assumed return.
            </p>
            <p className="text-zinc-400">
              Terminal value in {data.advisor.compounding.years_to_retirement} years:{' '}
              {money(data.advisor.compounding.terminal_projected)}.
              {data.advisor.compounding.compounding_crossover_age
                ? ` Growth overtakes annual contributions around age ${data.advisor.compounding.compounding_crossover_age}.`
                : ' Contribution-vs-growth crossover is not reached on this path.'}
            </p>
            <p className="text-[11px] text-zinc-500">{data.advisor.compounding.pace_reason}</p>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Map a book with a balance to open the compounding snapshot.</p>
        )}
        {data?.contribution.remaining_401k_room != null && (
          <p className="text-xs text-zinc-500">
            IRS employee 401(k) room remaining: {money(data.contribution.remaining_401k_room)} of{' '}
            {money(data.contribution.irs_401k_limit)}.
            {data.contribution.last_pay_date ? ` Latest stub ${data.contribution.last_pay_date}.` : ''}
          </p>
        )}
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Recommendations</h2>
        {(['do', 'watch', 'leave'] as const).map((lane) => {
          const rows = recs.filter((r) => r.lane === lane);
          if (rows.length === 0) return null;
          return (
            <div key={lane} className="space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">{lane}</p>
              <ul className="space-y-1.5 text-sm text-zinc-300">
                {rows.map((row) => (
                  <li key={row.text} className="leading-relaxed">
                    {row.text}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function AccountMapRow({
  account,
  busy,
  onMap,
}: {
  account: Account;
  busy: boolean;
  onMap: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-zinc-800 rounded-md px-3 py-2">
      <div>
        <p className="text-sm text-zinc-100">{account.custom_name || account.account_name}</p>
        <p className="text-[11px] text-zinc-500 font-mono">
          {account.account_subtype || account.account_type} · $
          {account.current_balance.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          {account.suggested_role ? ` · suggested ${account.suggested_role}` : ''}
        </p>
      </div>
      <select
        disabled={busy}
        value={account.mapped_role || ''}
        onChange={(e) =>
          void onMap({
            action: 'map_account',
            financial_account_id: account.id,
            role: e.target.value,
          })
        }
        className="bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100"
      >
        <option value="">Unmapped</option>
        <option value="401k">401(k)</option>
        <option value="long_term">Fidelity long-term</option>
        <option value="ignore">Ignore</option>
      </select>
    </div>
  );
}

function SleeveCard({
  title,
  sleeve,
  advisor,
}: {
  title: string;
  sleeve?: Sleeve;
  advisor?: AdvisorSleeve;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <h2 className="text-sm font-semibold text-white">{title}</h2>
      {!sleeve?.account_id ? (
        <p className="text-xs text-zinc-500">Map an account above. Investment Engine will not invent this book.</p>
      ) : (
        <>
          <p className="text-xs font-mono text-zinc-400">
            {sleeve.account_name} · balance $
            {sleeve.balance.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            {sleeve.as_of ? ` · as of ${sleeve.as_of}` : ''}
          </p>
          {sleeve.holdings_missing ? (
            <p className="text-sm text-amber-100 leading-relaxed">
              Holdings missing. Drop a statement above. Investment Engine will not invent a fund mix.
            </p>
          ) : (
            <>
              <p className="text-[11px] text-zinc-500">
                Source: {sleeve.holdings_source} · holdings $
                {sleeve.holdings_sum.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                {sleeve.balance_mismatch ? ' · does not match balance' : ''}
                {sleeve.stale ? ' · stale' : ''}
              </p>
              {advisor?.mix && (
                <p className="text-xs text-zinc-400">
                  Mix {advisor.mix.equity.toFixed(0)}% equity / {advisor.mix.bonds.toFixed(0)}% bonds /{' '}
                  {advisor.mix.cash.toFixed(0)}% cash
                  {advisor.gaps.some((g) => g.outside_band) ? ' · outside policy band' : ' · inside policy band'}
                </p>
              )}
              <table className="w-full text-xs text-left">
                <thead className="text-zinc-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-1">Fund</th>
                    <th className="py-1">Value</th>
                    <th className="py-1">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {sleeve.holdings.map((h) => (
                    <tr key={h.id} className="border-t border-zinc-800 text-zinc-300">
                      <td className="py-1.5">
                        <span className="font-mono text-indigo-300">{h.symbol || '—'}</span>{' '}
                        <span className="text-zinc-500">{h.name}</span>
                      </td>
                      <td className="py-1.5 font-mono">
                        ${h.market_value.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="py-1.5 font-mono text-zinc-500">
                        {h.cost_basis == null
                          ? '—'
                          : `$${h.cost_basis.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </div>
  );
}

function PolicyCard({
  title,
  policy,
  busy,
  onChange,
  onSave,
}: {
  title: string;
  policy?: Policy;
  busy: boolean;
  onChange: (next: Policy) => void;
  onSave: () => void;
}) {
  if (!policy) return null;
  const field = (key: keyof Policy, label: string) => (
    <label className="text-[10px] uppercase tracking-wider text-zinc-500">
      {label}
      <input
        type="number"
        value={Number(policy[key] || 0)}
        onChange={(e) => onChange({ ...policy, [key]: Number(e.target.value || 0) })}
        className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-100"
      />
    </label>
  );
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <h2 className="text-sm font-semibold text-white">{title}</h2>
      <div className="grid grid-cols-4 gap-2">
        {field('equity_pct', 'Equity')}
        {field('bonds_pct', 'Bonds')}
        {field('cash_pct', 'Cash')}
        {field('other_pct', 'Other')}
      </div>
      <textarea
        value={policy.notes}
        onChange={(e) => onChange({ ...policy, notes: e.target.value })}
        className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5 text-xs text-zinc-100 min-h-[60px]"
      />
      <button
        type="button"
        disabled={busy}
        onClick={onSave}
        className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-semibold px-3 py-2 rounded-lg"
      >
        Save policy
      </button>
    </div>
  );
}
