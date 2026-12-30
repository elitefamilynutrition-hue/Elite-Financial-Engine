'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Holding = {
  id: string;
  symbol: string | null;
  name: string | null;
  quantity: number;
  market_value: number;
  source: string;
  as_of: string | null;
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
};

type DraftHolding = {
  symbol: string | null;
  name: string;
  quantity: number | null;
  price: number | null;
  market_value: number;
};

type Desk = {
  lab_charter: string;
  gemini_configured: boolean;
  accounts: Account[];
  sleeves: { '401k': Sleeve; long_term: Sleeve };
  contribution: { ytd_employee: number | null; ytd_match: number | null; last_pay_date: string | null };
  recommendations: string[];
};

export default function GodModeLabPage() {
  const [data, setData] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    accountId: string;
    fileName: string;
    as_of: string | null;
    holdings: DraftHolding[];
    warning?: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/lab/god-mode');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Load failed (${res.status})`);
      setData(json as Desk);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load GOD MODE');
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
      setData(json as Desk);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed');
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
      setPreview({
        accountId,
        fileName: json.file_name || file.name,
        as_of: json.draft?.as_of || null,
        holdings: json.draft?.holdings || [],
        warning: json.warning,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <p className="text-sm text-zinc-500">Loading GOD MODE…</p>;
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · GOD MODE</p>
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

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Map accounts</h2>
        <p className="text-xs text-zinc-500">
          Plaid names do not always say 401(k) or long-term. Map each linked account once. God Mode ignores everything else.
        </p>
        <div className="space-y-2">
          {(data?.accounts || []).map((account) => (
            <div
              key={account.id}
              className="flex flex-wrap items-center justify-between gap-2 border border-zinc-800 rounded-md px-3 py-2"
            >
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
                  void post({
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
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <SleeveCard
          title="401(k)"
          sleeve={data?.sleeves['401k']}
          busy={busy}
          onUpload={uploadStatement}
        />
        <SleeveCard
          title="Fidelity long-term"
          sleeve={data?.sleeves.long_term}
          busy={busy}
          onUpload={uploadStatement}
        />
      </section>

      {preview && (
        <section className="rounded-lg border border-indigo-500/30 bg-zinc-900/60 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-indigo-300">Confirm statement holdings</h2>
          <p className="text-xs text-zinc-400">
            {preview.fileName}
            {preview.as_of ? ` · as of ${preview.as_of}` : ''}. Review every row before saving. Nothing is scored until you confirm.
          </p>
          {preview.warning && <p className="text-xs text-amber-300">{preview.warning}</p>}
          <div className="space-y-2">
            {preview.holdings.map((row, idx) => (
              <div key={`${row.name}-${idx}`} className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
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
                <button
                  type="button"
                  onClick={() =>
                    setPreview((p) =>
                      p ? { ...p, holdings: p.holdings.filter((_, i) => i !== idx) } : p
                    )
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
                        { symbol: '', name: '', quantity: null, price: null, market_value: 0 },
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
              disabled={busy}
              onClick={() =>
                void post({
                  action: 'confirm_statement',
                  financial_account_id: preview.accountId,
                  file_name: preview.fileName,
                  draft: {
                    as_of: preview.as_of,
                    holdings: preview.holdings,
                  },
                }).then(() => setPreview(null))
              }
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

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
        <h2 className="text-sm font-semibold text-white">Recommendations</h2>
        <ul className="space-y-2 text-sm text-zinc-300">
          {(data?.recommendations || []).map((line) => (
            <li key={line} className="leading-relaxed">
              {line}
            </li>
          ))}
        </ul>
        {data?.contribution.last_pay_date && (
          <p className="text-xs text-zinc-500">
            Contribution notes use the latest paystub dated {data.contribution.last_pay_date}.
          </p>
        )}
      </section>
    </div>
  );
}

function SleeveCard({
  title,
  sleeve,
  busy,
  onUpload,
}: {
  title: string;
  sleeve?: Sleeve;
  busy: boolean;
  onUpload: (accountId: string, file: File) => Promise<void>;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <h2 className="text-sm font-semibold text-white">{title}</h2>
      {!sleeve?.account_id ? (
        <p className="text-xs text-zinc-500">Map an account above. God Mode will not invent this book.</p>
      ) : (
        <>
          <p className="text-xs font-mono text-zinc-400">
            {sleeve.account_name} · balance $
            {sleeve.balance.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            {sleeve.as_of ? ` · as of ${sleeve.as_of}` : ''}
          </p>
          {sleeve.holdings_missing ? (
            <div className="rounded-md border border-amber-900/50 bg-amber-950/30 p-3 space-y-2">
              <p className="text-sm text-amber-100">Holdings missing</p>
              <p className="text-xs text-amber-200/80 leading-relaxed">
                This link returned a balance and no funds. Connect Plaid Investments, or upload the latest statement.
                God Mode will not invent a fund mix.
              </p>
              <label className="block text-xs text-zinc-300">
                Upload statement
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  disabled={busy}
                  className="mt-1 block w-full text-xs"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && sleeve.account_id) void onUpload(sleeve.account_id, file);
                  }}
                />
              </label>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-zinc-500">
                Source: {sleeve.holdings_source} · holdings $
                {sleeve.holdings_sum.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                {sleeve.balance_mismatch ? ' · does not match balance' : ''}
              </p>
              <table className="w-full text-xs text-left">
                <thead className="text-zinc-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-1">Fund</th>
                    <th className="py-1">Value</th>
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
                    </tr>
                  ))}
                </tbody>
              </table>
              <label className="block text-xs text-zinc-400">
                Replace with a newer statement
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  disabled={busy}
                  className="mt-1 block w-full text-xs"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && sleeve.account_id) void onUpload(sleeve.account_id, file);
                  }}
                />
              </label>
            </>
          )}
        </>
      )}
    </div>
  );
}
