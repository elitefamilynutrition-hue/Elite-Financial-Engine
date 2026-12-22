'use client';

import { useState, useEffect, useMemo } from 'react';
import { createBrowserSupabaseClient } from '@/lib/supabase-browser';
import type { PayoffAdviceResult } from '@/lib/analytics/payoff-advice';

interface ManualAccount {
  id: string;
  account_name: string;
  institution_name: string | null;
  current_balance: number;
  interest_rate: number;
  minimum_payment: number;
  status?: string | null;
  paid_off_at?: string | null;
  freed_monthly_cashflow?: number | null;
  updated_at: string;
}

interface ManualLiabilityCardProps {
  onChanged?: () => void;
  marginalTaxBracketPct?: number;
  payoffAdvice?: PayoffAdviceResult | null;
}

export function ManualLiabilityCard({
  onChanged,
  marginalTaxBracketPct = 24,
  payoffAdvice,
}: ManualLiabilityCardProps) {
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);
  const [accounts, setAccounts] = useState<ManualAccount[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<ManualAccount | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Add Liability Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newAccount, setNewAccount] = useState({
    account_name: '',
    institution_name: '',
    current_balance: '',
    interest_rate: '',
    minimum_payment: '',
  });

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<'standard' | 'principal'>('standard');
  const [paymentAmount, setPaymentAmount] = useState('');

  // Mark Paid Off Modal State
  const [payoffTarget, setPayoffTarget] = useState<ManualAccount | null>(null);
  const [freedMonthlyInput, setFreedMonthlyInput] = useState('');

  // Per-card Lump Sum Simulator State
  const [lumpSumById, setLumpSumById] = useState<Record<string, string>>({});

  // Schedule Modal State
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [scheduleData, setScheduleData] = useState<
    Array<{ date: string; interest: number; principal: number; balance: number }>
  >([]);

  const taxDragRate = Math.min(0.6, Math.max(0, Number(marginalTaxBracketPct || 24) / 100));

  const calculateLiveBalance = (account: ManualAccount) => {
    if ((account.status || 'active') === 'paid_off' || Number(account.current_balance) <= 0) {
      return 0;
    }
    const lastUpdate = new Date(account.updated_at).getTime();
    const now = Date.now();
    const daysElapsed = Math.max(0, (now - lastUpdate) / (1000 * 3600 * 24));
    const dailyRate = Number(account.interest_rate || 0) / 100 / 365;
    const accruedInterest = Number(account.current_balance) * dailyRate * daysElapsed;
    return Number(account.current_balance) + accruedInterest;
  };

  const generateSchedule = (account: ManualAccount) => {
    let balance = calculateLiveBalance(account);
    const monthlyRate = Number(account.interest_rate || 0) / 100 / 12;
    const payment = Number(account.minimum_payment || 0);
    const schedule = [];
    const currentDate = new Date();

    if (payment <= 0 || balance * monthlyRate >= payment) return;

    while (balance > 0 && schedule.length < 120) {
      currentDate.setMonth(currentDate.getMonth() + 1);
      const interest = balance * monthlyRate;
      let principal = payment - interest;
      if (balance < principal) principal = balance;
      balance -= principal;

      schedule.push({
        date: currentDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
        interest,
        principal,
        balance: Math.max(0, balance),
      });
    }
    setScheduleData(schedule);
    setIsScheduleModalOpen(true);
  };

  const fetchManualAccounts = async () => {
    const { data, error } = await supabase
      .from('manual_accounts')
      .select('*')
      .order('created_at', { ascending: false });

    if (data) setAccounts(data as ManualAccount[]);
    if (error) console.error('Error fetching manual accounts:', error);
  };

  useEffect(() => {
    void fetchManualAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddAccount = async () => {
    if (!newAccount.account_name || !newAccount.current_balance) return;
    setActionError(null);
    try {
      const res = await fetch('/api/manual-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_name: newAccount.account_name.trim(),
          institution_name: newAccount.institution_name.trim() || 'Manual Lender',
          current_balance: Number(newAccount.current_balance),
          interest_rate: Number(newAccount.interest_rate || 0),
          minimum_payment: Number(newAccount.minimum_payment || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save liability');

      setIsAddModalOpen(false);
      setNewAccount({
        account_name: '',
        institution_name: '',
        current_balance: '',
        interest_rate: '',
        minimum_payment: '',
      });
      await fetchManualAccounts();
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save liability');
    }
  };

  const handleLogPayment = async () => {
    if (!selectedAccount || !paymentAmount) return;
    setActionError(null);
    setBusyId(selectedAccount.id);
    try {
      const amountNum = Number(paymentAmount);
      const liveBalance = calculateLiveBalance(selectedAccount);
      const newBalance = Math.max(0, liveBalance - amountNum);

      const res = await fetch(`/api/manual-accounts/${selectedAccount.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: newBalance <= 0 ? 'mark_paid_off' : 'update',
          current_balance: newBalance,
          freed_monthly_cashflow: Number(selectedAccount.minimum_payment || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update balance');

      await supabase.from('manual_account_transactions').insert({
        manual_account_id: selectedAccount.id,
        transaction_date: new Date().toISOString(),
        amount: amountNum,
        transaction_type: paymentType === 'principal' ? 'lump_sum_strike' : 'standard_payment',
      });

      setIsPaymentModalOpen(false);
      setPaymentAmount('');
      await fetchManualAccounts();
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to log payment');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPaidOff = async () => {
    if (!payoffTarget) return;
    setActionError(null);
    setBusyId(payoffTarget.id);
    try {
      const freed = Math.max(0, Number(freedMonthlyInput || payoffTarget.minimum_payment || 0));
      const res = await fetch(`/api/manual-accounts/${payoffTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_paid_off',
          freed_monthly_cashflow: freed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to mark paid off');

      setPayoffTarget(null);
      setFreedMonthlyInput('');
      await fetchManualAccounts();
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to mark paid off');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (acc: ManualAccount) => {
    if (!window.confirm(`Remove "${acc.account_name}" from your balance sheet?`)) return;
    setActionError(null);
    setBusyId(acc.id);
    try {
      const res = await fetch(`/api/manual-accounts/${acc.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to remove account');
      await fetchManualAccounts();
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove account');
    } finally {
      setBusyId(null);
    }
  };

  const activeAccounts = accounts.filter(
    (a) => (a.status || 'active') !== 'paid_off' && Number(a.current_balance || 0) > 0
  );
  const paidOffAccounts = accounts.filter(
    (a) => a.status === 'paid_off' || Number(a.current_balance || 0) <= 0
  );

  return (
    <section className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Offline Liabilities &amp; Payoffs</h2>
          <p className="text-xs text-zinc-500">
            Synced directly into Net Worth, FIRE, War Room, and Freed Cash Flow advice.
          </p>
        </div>
        <button
          onClick={() => setIsAddModalOpen(true)}
          className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-semibold py-1.5 px-3 rounded-lg transition text-xs"
        >
          + Add Liability
        </button>
      </div>

      {actionError && (
        <div className="rounded-lg border border-rose-800/60 bg-rose-950/30 px-4 py-2 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {/* Freed Cash Flow Deployment Advice Banner (when loans have been paid off) */}
      {payoffAdvice && payoffAdvice.total_freed_monthly > 0 && payoffAdvice.primary && (
        <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-400">
                Payoff Win · +${Math.round(payoffAdvice.total_freed_monthly).toLocaleString('en-US')}/mo Freed
                {' '}(${Math.round(payoffAdvice.total_freed_annual).toLocaleString('en-US')}/yr)
              </p>
              <p className="text-base font-bold text-white mt-0.5">{payoffAdvice.primary.title}</p>
            </div>
            <span className="text-[11px] font-mono text-emerald-300/80 bg-emerald-950/60 border border-emerald-800/60 px-2.5 py-1 rounded-full">
              Cleared: {payoffAdvice.paid_off_names.join(', ')}
            </span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">{payoffAdvice.primary.detail}</p>
          {payoffAdvice.alternatives.length > 0 && (
            <div className="pt-2 border-t border-emerald-900/50 space-y-1">
              <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                Other ways to deploy your freed ${Math.round(payoffAdvice.total_freed_monthly).toLocaleString('en-US')}/mo
              </p>
              {payoffAdvice.alternatives.map((alt) => (
                <p key={alt.kind} className="text-xs text-zinc-400">
                  • <span className="text-zinc-200 font-medium">{alt.title}</span> — {alt.detail}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {activeAccounts.length === 0 ? (
        <div className="border border-dashed border-zinc-800 rounded-xl p-8 text-center text-zinc-500 text-sm">
          No active offline liabilities tracked. Click &apos;+ Add Liability&apos; to track a loan, or mark an existing one Paid Off to unlock freed cash-flow advice.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {activeAccounts.map((acc) => {
            const liveBalance = calculateLiveBalance(acc);
            const grossInput = lumpSumById[acc.id] || '';
            const lumpSumValue = Number(grossInput);
            const netLumpSum = lumpSumValue * (1 - taxDragRate);
            const monthsSaved =
              lumpSumValue > 0 && Number(acc.minimum_payment) > 0
                ? netLumpSum / Number(acc.minimum_payment)
                : 0;
            const isBusy = busyId === acc.id;

            return (
              <div
                key={acc.id}
                className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5 shadow-md"
              >
                <div className="flex flex-wrap justify-between items-start gap-2">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-wider text-rose-400">
                      Fixed Liability{acc.institution_name ? ` · ${acc.institution_name}` : ''}
                    </div>
                    <div className="font-bold text-xl text-white">{acc.account_name}</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => generateSchedule(acc)}
                      disabled={isBusy}
                      className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs font-semibold py-1.5 px-2.5 rounded transition"
                    >
                      Schedule
                    </button>
                    <button
                      onClick={() => {
                        setSelectedAccount(acc);
                        setIsPaymentModalOpen(true);
                      }}
                      disabled={isBusy}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-1.5 px-2.5 rounded transition"
                    >
                      Log Payment
                    </button>
                    <button
                      onClick={() => {
                        setPayoffTarget(acc);
                        setFreedMonthlyInput(String(Number(acc.minimum_payment || 0)));
                      }}
                      disabled={isBusy}
                      className="bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-600/50 text-emerald-300 text-xs font-semibold py-1.5 px-2.5 rounded transition"
                    >
                      Mark Paid Off
                    </button>
                    <button
                      onClick={() => void handleRemove(acc)}
                      disabled={isBusy}
                      className="bg-zinc-950 hover:bg-rose-950/40 border border-zinc-800 hover:border-rose-800 text-zinc-400 hover:text-rose-300 text-xs font-semibold py-1.5 px-2 rounded transition"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 border-y border-zinc-800 py-4">
                  <div>
                    <div className="text-xs text-zinc-500 font-mono uppercase">Live Balance</div>
                    <div className="text-xl font-bold text-rose-400">
                      $
                      {liveBalance.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500 font-mono uppercase">Interest Rate</div>
                    <div className="text-xl font-bold text-zinc-200">
                      {Number(acc.interest_rate || 0).toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500 font-mono uppercase">Min. Payment</div>
                    <div className="text-xl font-bold text-zinc-200">
                      ${Number(acc.minimum_payment || 0).toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 bg-zinc-950 p-4 rounded-lg border border-zinc-800">
                  <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                    Lump Sum Payoff Simulator
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-zinc-500">$</span>
                    <input
                      type="number"
                      placeholder="Gross Lump Sum Amount (Bonus, RSU, Gift)"
                      className="w-full bg-zinc-900 border border-zinc-700 rounded py-2 pl-7 pr-3 text-sm text-white focus:outline-none focus:border-indigo-500"
                      value={grossInput}
                      onChange={(e) =>
                        setLumpSumById((prev) => ({ ...prev, [acc.id]: e.target.value }))
                      }
                    />
                  </div>
                  {lumpSumValue > 0 && (
                    <div className="text-xs text-zinc-400 leading-relaxed">
                      Net cash after{' '}
                      <span className="text-zinc-200 font-semibold">
                        {(taxDragRate * 100).toFixed(0)}% marginal tax drag
                      </span>{' '}
                      is <span className="text-emerald-400 font-bold">${netLumpSum.toFixed(2)}</span>
                      . Applying strictly to principal removes{' '}
                      <span className="text-indigo-400 font-bold">
                        ~{monthsSaved.toFixed(1)} months
                      </span>{' '}
                      of scheduled payments.
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Paid-Off Wins Archive */}
      {paidOffAccounts.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2.5">
          <p className="text-xs font-mono uppercase tracking-wider text-emerald-400">
            Paid-Off Wins ({paidOffAccounts.length})
          </p>
          <div className="divide-y divide-zinc-800">
            {paidOffAccounts.map((acc) => {
              const freed = Number(acc.freed_monthly_cashflow ?? acc.minimum_payment ?? 0);
              return (
                <div
                  key={acc.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-zinc-100">{acc.account_name}</span>
                    <span className="ml-2 text-emerald-400 font-mono">
                      +${freed.toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo freed
                    </span>
                    {acc.paid_off_at && (
                      <span className="ml-2 text-zinc-500 font-mono text-[10px]">
                        paid off {acc.paid_off_at.slice(0, 10)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => void handleRemove(acc)}
                    className="text-[11px] text-zinc-500 hover:text-rose-400 transition"
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mark Paid Off Modal */}
      {payoffTarget && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-zinc-900 border border-emerald-700/50 rounded-xl p-6 w-full max-w-md space-y-5 shadow-2xl">
            <div>
              <p className="text-xs font-mono uppercase text-emerald-400">Debt Eliminated</p>
              <h3 className="text-xl font-bold text-white mt-0.5">
                Mark {payoffTarget.account_name} Paid Off
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                We&apos;ll set its balance to $0, update Net Worth &amp; FIRE immediately, and calculate the highest-impact move for your freed monthly cash flow.
              </p>
            </div>
            <div>
              <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                Monthly Cash Flow Freed Up
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-zinc-500">$</span>
                <input
                  type="number"
                  autoFocus
                  className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 pl-7 pr-3 text-white focus:outline-none focus:border-emerald-500"
                  value={freedMonthlyInput}
                  onChange={(e) => setFreedMonthlyInput(e.target.value)}
                />
              </div>
              <p className="text-[11px] text-zinc-500 mt-1">
                Defaults to your minimum payment (${Number(payoffTarget.minimum_payment || 0).toFixed(0)}/mo). Adjust if insurance or extras dropped too.
              </p>
            </div>
            <div className="flex gap-3 justify-end pt-2">
              <button
                onClick={() => setPayoffTarget(null)}
                className="px-4 py-2 text-sm font-semibold text-zinc-400 hover:text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmPaidOff()}
                disabled={busyId === payoffTarget.id}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-5 py-2 text-sm font-semibold rounded transition"
              >
                Confirm Paid Off
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log Payment Modal */}
      {isPaymentModalOpen && selectedAccount && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 w-full max-w-md space-y-6 shadow-2xl">
            <div>
              <h3 className="text-xl font-bold text-white">Log Capital Deployment</h3>
              <p className="text-sm text-zinc-400">Target: {selectedAccount.account_name}</p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                  Deployment Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setPaymentType('standard')}
                    className={`py-2 text-sm font-semibold rounded border ${
                      paymentType === 'standard'
                        ? 'bg-zinc-800 border-indigo-500 text-white'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-600'
                    }`}
                  >
                    Standard Payment
                  </button>
                  <button
                    onClick={() => setPaymentType('principal')}
                    className={`py-2 text-sm font-semibold rounded border ${
                      paymentType === 'principal'
                        ? 'bg-zinc-800 border-emerald-500 text-white'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-600'
                    }`}
                  >
                    Principal-Only Lump Sum
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                  Amount
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-zinc-500">$</span>
                  <input
                    type="number"
                    autoFocus
                    className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 pl-7 pr-3 text-white focus:outline-none focus:border-indigo-500"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-zinc-400 hover:text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleLogPayment()}
                disabled={!paymentAmount || Number(paymentAmount) <= 0}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-5 py-2 text-sm font-semibold rounded transition"
              >
                Execute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Liability Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 w-full max-w-md space-y-6 shadow-2xl">
            <div>
              <h3 className="text-xl font-bold text-white">Track New Liability</h3>
              <p className="text-sm text-zinc-400">Enter the fixed loan parameters.</p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                  Liability Name
                </label>
                <input
                  type="text"
                  placeholder="e.g., Motorcycle loan / Auto loan"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 px-3 text-white focus:outline-none focus:border-indigo-500"
                  value={newAccount.account_name}
                  onChange={(e) => setNewAccount({ ...newAccount, account_name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                  Institution (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g., Credit Union / Lender"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 px-3 text-white focus:outline-none focus:border-indigo-500"
                  value={newAccount.institution_name}
                  onChange={(e) =>
                    setNewAccount({ ...newAccount, institution_name: e.target.value })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                    Current Balance
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-zinc-500">$</span>
                    <input
                      type="number"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 pl-7 pr-3 text-white focus:outline-none focus:border-indigo-500"
                      value={newAccount.current_balance}
                      onChange={(e) =>
                        setNewAccount({ ...newAccount, current_balance: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                    Interest Rate (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 px-3 text-white focus:outline-none focus:border-indigo-500"
                    value={newAccount.interest_rate}
                    onChange={(e) =>
                      setNewAccount({ ...newAccount, interest_rate: e.target.value })
                    }
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-zinc-500 mb-1.5">
                  Minimum Monthly Payment
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-zinc-500">$</span>
                  <input
                    type="number"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded py-2 pl-7 pr-3 text-white focus:outline-none focus:border-indigo-500"
                    value={newAccount.minimum_payment}
                    onChange={(e) =>
                      setNewAccount({ ...newAccount, minimum_payment: e.target.value })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-zinc-400 hover:text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleAddAccount()}
                disabled={!newAccount.account_name || !newAccount.current_balance}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-5 py-2 text-sm font-semibold rounded transition"
              >
                Save Liability
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Amortization Schedule Modal */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-xl font-bold text-white">Amortization Curve</h3>
                <p className="text-sm text-zinc-400">
                  Projected payoff timeline based on standard minimums.
                </p>
              </div>
              <button
                onClick={() => setIsScheduleModalOpen(false)}
                className="text-zinc-500 hover:text-zinc-300 text-sm font-mono"
              >
                Close
              </button>
            </div>

            <div className="overflow-y-auto flex-1 bg-zinc-950 border border-zinc-800 rounded-lg">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-900 border-b border-zinc-800 text-zinc-400 uppercase text-xs sticky top-0">
                  <tr>
                    <th className="p-4">Date</th>
                    <th className="p-4 text-right">Principal</th>
                    <th className="p-4 text-right">Interest</th>
                    <th className="p-4 text-right">Remaining Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {scheduleData.map((row, i) => (
                    <tr key={i} className="hover:bg-zinc-800/40 transition">
                      <td className="p-4 font-mono text-zinc-300">{row.date}</td>
                      <td className="p-4 text-right text-emerald-400 font-mono">
                        ${row.principal.toFixed(2)}
                      </td>
                      <td className="p-4 text-right text-rose-400 font-mono">
                        ${row.interest.toFixed(2)}
                      </td>
                      <td className="p-4 text-right text-zinc-100 font-bold font-mono">
                        ${row.balance.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
