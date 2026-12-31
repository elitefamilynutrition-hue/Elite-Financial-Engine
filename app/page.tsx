'use client';

import { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { PlaidLinkButton } from '@/components/PlaidLinkButton';
import { PlaidReconnectButton, type ReauthItem } from '@/components/PlaidReconnectButton';
import { InfoTip } from '@/components/Dashboard/MetricExplain';
import { TelemetryGrid } from '@/components/TelemetryGrid';
import CapitalSimulator from '@/components/CapitalSimulator';
import SettingsDrawer from '@/components/SettingsDrawer';
import { ManualLiabilityCard } from '@/components/ManualLiabilityCard';
import { AuditChatDrawer } from '@/components/AuditChatDrawer';
import { CategoryBurnDrawer } from '@/components/CategoryBurnDrawer';
import { AnomalyReviewPanel, type AnomalyItem } from '@/components/AnomalyReviewPanel';
import {
  SurvivalCorrelationPanel,
  type SurvivalCorrelationGroup,
} from '@/components/SurvivalCorrelationPanel';
import DayZeroIntake from '@/components/DayZeroIntake';
import { createBrowserSupabaseClient } from '@/lib/supabase-browser';
import NetWorthTrendChart from '@/components/Dashboard/NetWorthTrendChart'; 
import CashFlowCreepChart from '@/components/Dashboard/CashFlowCreepChart';
import WealthMatrixChart, { type FireDashboardPayload } from '@/components/Dashboard/WealthMatrixChart';
import { SavingsRatioCard, type SavingsRatioPayload } from '@/components/Dashboard/SavingsRatioCard';
import { TaxDragCard, TrueSavingsCard } from '@/components/Dashboard/PaycheckMetricsCards';
import type { PaycheckMetrics } from '@/lib/analytics/paycheck-metrics';
import { SubscriptionAuditCard, type SubscriptionLeakRow } from '@/components/Dashboard/SubscriptionAuditCard';
import { HouseholdCard } from '@/components/Dashboard/HouseholdCard';
import ActionMovesStrip, { type DashboardFreshness } from '@/components/Dashboard/ActionMovesStrip';
import BaselineMatrixSection from '@/components/Dashboard/BaselineMatrixSection';
import RecentTransactionsPanel from '@/components/Dashboard/RecentTransactionsPanel';
import type { CategoryBucketId } from '@/lib/analytics/category-buckets';
import { computeLiveNetWorth, isPaidOffAccount } from '@/lib/analytics/net-worth';
import type { PayoffAdviceResult } from '@/lib/analytics/payoff-advice';
import type { LoanPaymentPrompt } from '@/lib/analytics/manual-loan';
import { resolveIntent } from '@/lib/analytics/intent';
import { isSubscriptionActive } from '@/lib/billing/subscription';
import { LegalFooter } from '@/components/LegalFooter';
import InvestmentReviewBanner from '@/components/lab/InvestmentReviewBanner';

type BurnMerchantRow = {
  merchant_key: string;
  display_name: string;
  amount: number;
  pct: number;
  count: number;
  intent?: string;
};

function DashboardContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const currentTab = searchParams.get('tab') || 'dashboard';
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);
  const billingSuccess = searchParams.get('billing') === 'success';

  const setTab = (tab: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', tab);
    router.push(`${pathname}?${params.toString()}`);
  };

  const [accounts, setAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [classificationRules, setClassificationRules] = useState<any[]>([]);
  const [auditReport, setAuditReport] = useState<string | null>(null);
  const [baselineTelemetry, setBaselineTelemetry] = useState<any>(null);
  const [freshness, setFreshness] = useState<DashboardFreshness | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [userId, setUserId] = useState<string>('');
  const [isSnapshotting, setIsSnapshotting] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [entitlementChecked, setEntitlementChecked] = useState(false);
  const [hasSubscription, setHasSubscription] = useState(false);
  const [activatingBilling, setActivatingBilling] = useState(false);
  const [burnBucketId, setBurnBucketId] = useState<CategoryBucketId | null>(null);
  const [burnBuckets, setBurnBuckets] = useState<
    { bucketId: CategoryBucketId; label: string; amount: number; dominantIntent: 'survival' | 'creep'; percentage: number }[]
  >([]);
  const [burnTotal, setBurnTotal] = useState<number | null>(null);
  const [burnSurvivalTotal, setBurnSurvivalTotal] = useState<number | null>(null);
  const [burnCreepTotal, setBurnCreepTotal] = useState<number | null>(null);
  const [burnTopMerchants, setBurnTopMerchants] = useState<BurnMerchantRow[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [survivalCorrelations, setSurvivalCorrelations] = useState<SurvivalCorrelationGroup[]>([]);
  const [sinkingFunds, setSinkingFunds] = useState<
    { id?: string | number; fund_name?: string; target_amount: number; recurring_schedule?: string; due_date?: string }[]
  >([]);
  const [chatSeed, setChatSeed] = useState<string | null>(null);
  const [savingsRatio, setSavingsRatio] = useState<SavingsRatioPayload | null>(null);
  const [paycheckMetrics, setPaycheckMetrics] = useState<PaycheckMetrics | null>(null);
  const [subscriptionLeaks, setSubscriptionLeaks] = useState<SubscriptionLeakRow[]>([]);
  const [firePayload, setFirePayload] = useState<FireDashboardPayload | null>(null);
  const [excludeBusyId, setExcludeBusyId] = useState<string | null>(null);
  const [payoffBusyId, setPayoffBusyId] = useState<string | null>(null);
  const [payoffTarget, setPayoffTarget] = useState<any | null>(null);
  const [freedMonthlyInput, setFreedMonthlyInput] = useState('');
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [labAllowed, setLabAllowed] = useState(false);
  const [investmentReviewCount, setInvestmentReviewCount] = useState(0);
  const [reauthItems, setReauthItems] = useState<ReauthItem[]>([]);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [manualDebt, setManualDebt] = useState(0);
  const [payoffAdvice, setPayoffAdvice] = useState<PayoffAdviceResult | null>(null);
  const [loanPaymentPrompts, setLoanPaymentPrompts] = useState<LoanPaymentPrompt[]>([]);
  const [profileSummary, setProfileSummary] = useState({
    target_emergency_months: 6,
    current_age: 35,
    target_retirement_age: 55,
    marginal_tax_bracket: 24,
    expected_return_pct: 8,
  });
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreMenuOpen]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  const startCheckout = async () => {
    setIsUpgrading(true);
    try {
      const res = await fetch('/api/billing/checkout', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(
          data.error ||
            'Checkout is not available. Confirm Stripe test keys are set on this deployment.'
        );
      }
      window.location.href = data.url;
    } catch (err: unknown) {
      console.error('Trial checkout failed:', err);
      alert(err instanceof Error ? err.message : 'Unable to start checkout.');
      setIsUpgrading(false);
    }
  };

  const openBillingPortal = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await fetch('/api/billing/portal', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Unable to open billing portal.');
      }
      window.location.href = data.url;
    } catch (err: unknown) {
      console.error('Billing portal failed:', err);
      alert(err instanceof Error ? err.message : 'Unable to open billing portal.');
      setIsOpeningPortal(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const checkOnce = async (): Promise<boolean> => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        if (!cancelled) {
          setHasSubscription(false);
          setEntitlementChecked(true);
          setActivatingBilling(false);
        }
        return false;
      }

      if (!cancelled) setUserId(session.user.id);

      const [{ data, error }, labRes] = await Promise.all([
        supabase
          .from('user_financial_profiles')
          .select('id, subscription_status')
          .eq('user_id', session.user.id)
          .maybeSingle(),
        fetch('/api/lab/access')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const isAdmin = Boolean(labRes?.is_admin);
      const entitled = isAdmin || isSubscriptionActive(data?.subscription_status);
      if (!cancelled) {
        if (labRes) {
          setLabAllowed(Boolean(labRes.lab_allowed));
          setInvestmentReviewCount(Number(labRes.investment_review_count || 0));
        }
        setHasSubscription(entitled);
        setEntitlementChecked(true);
        if (entitled && (error || !data?.id)) {
          setNeedsOnboarding(true);
        }
      }
      return entitled;
    };

    const run = async () => {
      const entitled = await checkOnce();
      if (cancelled) return;

      if (entitled) {
        setActivatingBilling(false);
        if (billingSuccess) {
          router.replace(pathname);
        }
        return;
      }

      if (!billingSuccess) {
        setActivatingBilling(false);
        return;
      }

      // Webhook may lag Checkout redirect — poll briefly for trialing/active.
      setActivatingBilling(true);
      for (let i = 0; i < 12 && !cancelled; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const ok = await checkOnce();
        if (cancelled) return;
        if (ok) {
          setActivatingBilling(false);
          router.replace(pathname);
          return;
        }
      }
      setActivatingBilling(false);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [supabase, searchParams, billingSuccess, pathname, router]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const handleNameUpdate = async (accountId: string) => {
    if (!editValue.trim()) {
      setEditingId(null);
      return;
    }
    setAccounts(accounts.map(acc => 
      acc.id === accountId ? { ...acc, custom_name: editValue } : acc
    ));
    setEditingId(null);

    const { error } = await supabase
      .from('financial_accounts')
      .update({ custom_name: editValue })
      .eq('id', accountId);

    if (error) console.error('Failed to update nickname:', error);
  };

  const fetchDashboardData = async () => {
    try {
      const res = await fetch('/api/telemetry/dashboard', { cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const statusHint =
          res.status === 401
            ? 'Session expired — sign in again.'
            : res.status === 402
              ? 'Subscription required — start or renew your trial.'
              : res.status === 429
                ? 'Too many requests — wait a moment and retry.'
                : payload.error || `Dashboard failed (${res.status}).`;
        setDashboardError(statusHint);
        console.error('Dashboard API status:', res.status, payload);
        return;
      }
      if (payload.status !== 'SUCCESS') {
        setDashboardError(payload.error || 'Dashboard returned an unexpected response.');
        return;
      }

      setDashboardError(null);
      if (payload.user_id) setUserId(payload.user_id);
      setAccounts(payload.accounts || []);
      setTransactions(payload.recent_transactions || []);
      setClassificationRules(payload.classification_rules || []);
      if (payload.freshness) setFreshness(payload.freshness);
      if (payload.telemetry) setBaselineTelemetry(payload.telemetry);
      if (payload.burn?.buckets) setBurnBuckets(payload.burn.buckets);
      setBurnTotal(
        typeof payload.burn?.operational_burn === 'number' ? payload.burn.operational_burn : null
      );
      setBurnSurvivalTotal(
        typeof payload.burn?.survival_total === 'number' ? payload.burn.survival_total : null
      );
      setBurnCreepTotal(
        typeof payload.burn?.creep_total === 'number' ? payload.burn.creep_total : null
      );
      setBurnTopMerchants(Array.isArray(payload.burn?.top_merchants) ? payload.burn.top_merchants : []);
      setAnomalies(Array.isArray(payload.anomalies) ? payload.anomalies : []);
      setSurvivalCorrelations(
        Array.isArray(payload.telemetry?.survival_correlations)
          ? payload.telemetry.survival_correlations
          : []
      );
      setSinkingFunds(Array.isArray(payload.sinking_funds) ? payload.sinking_funds : []);
      setSavingsRatio(payload.savings_ratio || null);
      setPaycheckMetrics(payload.paycheck_metrics || null);
      setSubscriptionLeaks(Array.isArray(payload.subscription_leaks) ? payload.subscription_leaks : []);
      if (Array.isArray(payload.items_requiring_reauth)) {
        setReauthItems(payload.items_requiring_reauth);
      } else {
        setReauthItems([]);
      }
      setFirePayload(payload.fire || null);
      setManualDebt(Number(payload.net_worth?.manualDebt || 0));
      setPayoffAdvice(payload.payoff_advice || null);
      setLoanPaymentPrompts(Array.isArray(payload.loan_payment_prompts) ? payload.loan_payment_prompts : []);
      if (payload.profile_summary) {
        setProfileSummary({
          target_emergency_months: Number(payload.profile_summary.target_emergency_months || 6),
          current_age: Number(payload.profile_summary.current_age || 35),
          target_retirement_age: Number(payload.profile_summary.target_retirement_age || 55),
          marginal_tax_bracket: Number(payload.profile_summary.marginal_tax_bracket || 24),
          expected_return_pct: Number(payload.profile_summary.expected_return_pct || 8),
        });
      }
      setRefreshKey((k) => k + 1);
    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
      setDashboardError(
        error instanceof Error ? error.message : 'Network error loading dashboard.'
      );
    }
  };

  /** Default: resume Plaid next_cursor. Pass forceReset for explicit full history refresh. */
  const syncTransactions = async (forceReset = false) => {
    setIsSyncing(true);
    try {
      const url = forceReset
        ? '/api/plaid/sync-transactions?reset=true'
        : '/api/plaid/sync-transactions';
      const res = await fetch(url, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' }
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || `HTTP error! status: ${res.status}`);
      }

      if (Array.isArray(data.items_requiring_reauth) && data.items_requiring_reauth.length > 0) {
        setReauthItems(data.items_requiring_reauth);
      } else {
        setReauthItems([]);
        if (data.sync_errors && data.sync_errors.length > 0) {
          setDashboardError(`Sync partially failed: ${data.sync_errors.join(' · ')}`);
        }
      }

      if (data.status === 'SUCCESS' || data.message) await fetchDashboardData();
    } catch (error: any) {
      console.error('Failed to sync transactions:', error.message || error);
      setDashboardError(`Sync failed: ${error.message || 'Unknown error'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleReauthSuccess = async (itemId: string) => {
    setReauthItems((prev) => prev.filter((item) => item.item_id !== itemId));
    await syncTransactions(false);
  };

  useEffect(() => {
    if (hasSubscription) {
      fetchDashboardData();
    }
  }, [hasSubscription]);

  useEffect(() => {
    if (!entitlementChecked) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/lab/access', { credentials: 'same-origin' });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setLabAllowed(Boolean(data.lab_allowed));
      } catch {
        if (!cancelled) setLabAllowed(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entitlementChecked, hasSubscription]);

  const runGeminiAudit = async () => {
    setIsAuditing(true);
    setAuditReport(null);
    try {
      const res = await fetch('/api/audit', { method: 'POST' });
      const data = await res.json();
      if (data.auditReport) {
        setAuditReport(data.auditReport);
      } else {
        alert(data.error || 'Failed to run audit');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsAuditing(false);
    }
  };

  const runManualSnapshot = async () => {
    if (!userId) return;
    setIsSnapshotting(true);
    try {
      const res = await fetch(`/api/snapshot?userId=${userId}`, { method: 'POST' });
      if (!res.ok) {
        const errorPayload = await res.json();
        throw new Error(`Database Reject: ${errorPayload.error || res.statusText}`);
      }

      await fetchDashboardData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSnapshotting(false);
    }
  };

  // Balance Sheet lists all linked accounts; NW totals omit exclude_from_net_worth and paid-off loans.
  const depositoryAccounts = accounts.filter(a => (a.account_type || '').toLowerCase() === 'depository');
  const investmentAccounts = accounts.filter(a => (a.account_type || '').toLowerCase() === 'investment' || (a.account_type || '').toLowerCase() === 'brokerage');
  const isLinkedLiability = (a: any) => {
    const type = (a.account_type || '').toLowerCase();
    return type === 'credit' || type === 'loan';
  };
  const liabilityAccounts = accounts.filter(a => isLinkedLiability(a) && !isPaidOffAccount(a));
  const paidOffLinkedLiabilities = accounts.filter(a => isLinkedLiability(a) && isPaidOffAccount(a));

  const { liquidCapital, investmentCapital, revolvingDebt } = computeLiveNetWorth(accounts);
  const totalDebt = revolvingDebt + manualDebt;
  const totalNetWorth = liquidCapital + investmentCapital - totalDebt;

  const toggleAccountExclusion = async (accountId: string, next: boolean) => {
    setExcludeBusyId(accountId);
    try {
      const res = await fetch(`/api/accounts/${accountId}/exclude`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exclude_from_net_worth: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update exclusion');
      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, exclude_from_net_worth: next } : a))
      );
      await fetchDashboardData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update account exclusion');
    } finally {
      setExcludeBusyId(null);
    }
  };

  const markLinkedLoanPaidOff = async () => {
    if (!payoffTarget) return;
    setPayoffBusyId(payoffTarget.id);
    try {
      const res = await fetch(`/api/accounts/${payoffTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_paid_off',
          freed_monthly_cashflow: Math.max(0, Number(freedMonthlyInput || 0)),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to mark loan paid off');
      setPayoffTarget(null);
      setFreedMonthlyInput('');
      await fetchDashboardData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to mark loan paid off');
    } finally {
      setPayoffBusyId(null);
    }
  };

  const reactivateLinkedLoan = async (accountId: string) => {
    setPayoffBusyId(accountId);
    try {
      const res = await fetch(`/api/accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reactivate' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to restore loan');
      await fetchDashboardData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to restore loan');
    } finally {
      setPayoffBusyId(null);
    }
  };

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  
  const trailingBurn = transactions
    .filter((t) => {
      const amt = Number(t.amount || 0);
      const txDate = new Date(t.date);

      // Must be within 30 days and a positive debit (outflow)
      if (txDate < thirtyDaysAgo || amt <= 0) return false;

      const intent = resolveIntent(t);
      // Living burn = survival + creep; transfers/offense stay out.
      return intent === 'survival' || intent === 'creep';
    })
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const renderCard = (acc: any, colorClass: string, allowPayoff = false) => (
    <div key={acc.id} className={`bg-zinc-900 border rounded-xl p-5 space-y-2 shadow-sm ${acc.exclude_from_net_worth ? 'border-amber-500/30 opacity-80' : 'border-zinc-800'}`}>
      <div className="flex justify-between items-start gap-2">
        <div className={`text-xs font-mono uppercase tracking-wider ${colorClass}`}>
          {acc.account_subtype || acc.account_type}
        </div>
        <label className="flex items-center gap-1.5 text-[10px] text-zinc-500 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={Boolean(acc.exclude_from_net_worth)}
            disabled={excludeBusyId === acc.id}
            onChange={(e) => toggleAccountExclusion(acc.id, e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-950"
          />
          Exclude from NW
        </label>
      </div>
      {editingId === acc.id ? (
        <input
          autoFocus
          className="w-full bg-zinc-950 border border-indigo-500 rounded px-2 py-0.5 text-lg font-semibold text-white focus:outline-none"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={() => handleNameUpdate(acc.id)}
          onKeyDown={(e) => e.key === 'Enter' && handleNameUpdate(acc.id)}
        />
      ) : (
        <div 
          className="font-semibold text-lg cursor-pointer hover:text-indigo-400 transition truncate"
          onClick={() => { setEditingId(acc.id); setEditValue(acc.custom_name || acc.account_name); }}
          title="Click to rename"
        >
          {acc.custom_name || acc.account_name}
        </div>
      )}
      <div className="text-2xl font-bold tracking-tight">
        ${Number(acc.current_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
      </div>
      {acc.exclude_from_net_worth ? (
        <p className="text-[10px] text-amber-500">Omitted from net worth aggregates</p>
      ) : null}
      {allowPayoff ? (
        <button
          type="button"
          disabled={payoffBusyId === acc.id}
          onClick={() => {
            setPayoffTarget(acc);
            setFreedMonthlyInput('');
          }}
          className="mt-1 w-full bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-600/50 text-emerald-300 text-xs font-semibold py-1.5 px-2.5 rounded transition disabled:opacity-50"
        >
          Mark Paid Off
        </button>
      ) : null}
    </div>
  );

  if (!entitlementChecked || activatingBilling) {
    return (
      <main className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center gap-2 text-zinc-500">
        <p>{activatingBilling ? 'Activating subscription…' : 'Checking subscription…'}</p>
        {activatingBilling ? (
          <p className="text-xs text-zinc-600">Waiting for Stripe webhook — usually a few seconds.</p>
        ) : null}
      </main>
    );
  }

  if (!hasSubscription) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 flex items-center justify-center">
        <div className="w-full max-w-lg space-y-6 border border-zinc-800 bg-zinc-900/80 rounded-xl p-8">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Elite Capital Engine</p>
            <h1 className="text-2xl font-bold text-white">Start your 7-day trial</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Invite beta access requires an active subscription. Card on file —{' '}
              <span className="text-zinc-200">7 days free</span>, then{' '}
              <span className="text-zinc-200">$20/month</span>. Cancel anytime in Stripe.
            </p>
            {billingSuccess ? (
              <p className="text-sm text-amber-400/90">
                Checkout finished, but entitlement is not active yet. Wait a moment and refresh, or
                contact support if this persists.
              </p>
            ) : null}
          </div>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Not financial, tax, or investment advice. By continuing you agree to the{' '}
            <Link href="/legal" className="text-indigo-400 hover:underline">
              Legal
            </Link>{' '}
            stubs (Terms &amp; Privacy).
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              onClick={startCheckout}
              disabled={isUpgrading}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold py-3 px-4 rounded-lg transition text-sm"
            >
              {isUpgrading ? 'Redirecting…' : 'Start 7-day trial'}
            </button>
            {labAllowed ? (
              <Link
                href="/lab"
                className="flex-1 text-center bg-amber-950/40 hover:bg-amber-900/50 border border-amber-800/60 text-amber-200 font-semibold py-3 px-4 rounded-lg transition text-sm"
              >
                Lab
              </Link>
            ) : null}
            <button
              onClick={handleSignOut}
              className="bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 font-semibold py-3 px-4 rounded-lg transition text-sm"
            >
              Sign out
            </button>
          </div>
          <LegalFooter className="pt-2" />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
      {needsOnboarding && (
        <DayZeroIntake onComplete={() => {
          setNeedsOnboarding(false);
          fetchDashboardData();
        }} />
      )}
      
      <div className="max-w-6xl mx-auto space-y-10">
        {labAllowed ? <InvestmentReviewBanner count={investmentReviewCount} /> : null}
        {(dashboardError || (reauthItems.length > 0 && currentTab !== 'dashboard')) && (
          <div
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-amber-800/50 bg-amber-950/25 px-4 py-2.5 text-xs text-amber-100"
            role="alert"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {dashboardError && <span className="text-rose-200">{dashboardError}</span>}
              {currentTab !== 'dashboard' &&
                reauthItems.map((item) => (
                  <span key={item.item_id} className="inline-flex items-center gap-2">
                    <span>
                      {item.institution_name || `Bank ${item.item_id.slice(0, 6)}`} needs reconnect
                    </span>
                    <PlaidReconnectButton
                      itemId={item.item_id}
                      institutionName={item.institution_name}
                      onSuccess={() => {
                        void handleReauthSuccess(item.item_id);
                      }}
                    />
                  </span>
                ))}
            </div>
            {dashboardError && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void fetchDashboardData();
                  }}
                  className="bg-rose-800/60 hover:bg-rose-700/70 text-rose-50 font-semibold py-1 px-2.5 rounded-md transition text-[11px]"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setDashboardError(null)}
                  className="text-zinc-400 hover:text-zinc-200 text-[11px] px-1"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}
        <header className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 border-b border-zinc-800 pb-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold tracking-tight text-white">Elite Capital Engine</h1>
              <InfoTip
                title="Command Bar Guide"
                body="Sync Telemetry pulls latest Plaid balances & transactions. Sparring Chat opens your AI financial coach. Configure Targets opens paystub upload, YTD, tax, and goal settings. Use More for Full refresh, Gemini Audit, Snapshots, Lab, Billing, and Sign out."
              />
            </div>
            <p className="text-zinc-400 text-sm">Automated sync and intelligent portfolio telemetry</p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap justify-end">
            <button
              onClick={() => syncTransactions(false)}
              disabled={isSyncing}
              title="Pull latest balances and transactions from linked banks"
              className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-50 text-zinc-200 font-semibold py-2 px-3.5 rounded-lg transition flex items-center gap-2 text-sm"
            >
              <span className={`h-2 w-2 rounded-full ${isSyncing ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} />
              {isSyncing ? 'Syncing...' : 'Sync Telemetry'}
            </button>
            <button
              onClick={() => setIsChatOpen(true)}
              title="Ask AI questions about your cash flow, taxes, or portfolio"
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2 px-3.5 rounded-lg transition flex items-center gap-2 text-sm shadow-lg shadow-indigo-500/20"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
              </svg>
              Sparring Chat
            </button>
            <button
              onClick={() => setIsSettingsOpen(true)}
              title="Upload paystubs, edit income/tax/YTD settings, and tune goals"
              className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-semibold py-2 px-3.5 rounded-lg transition text-sm"
            >
              Configure Targets
            </button>
            <PlaidLinkButton onSuccessAction={() => { syncTransactions(); fetchDashboardData(); }} />

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                aria-expanded={moreMenuOpen}
                className="bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-semibold py-2 px-3.5 rounded-lg transition text-sm inline-flex items-center gap-1.5"
              >
                <span>More</span>
                <span className="text-[10px] text-zinc-500">{moreMenuOpen ? '▲' : '▼'}</span>
              </button>
              {moreMenuOpen && (
                <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-xl border border-zinc-700 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur space-y-1">
                  <button
                    type="button"
                    disabled={isAuditing || accounts.length === 0}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void runGeminiAudit();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-900 disabled:opacity-40 transition"
                  >
                    <p className="text-xs font-semibold text-indigo-300">
                      {isAuditing ? 'Auditing Portfolios...' : 'Run Gemini Audit'}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Full AI forensic review of balances & spend. Not financial/tax advice.
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={isSnapshotting || !userId}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void runManualSnapshot();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-900 disabled:opacity-40 transition"
                  >
                    <p className="text-xs font-semibold text-emerald-300">
                      {isSnapshotting ? 'Stamping...' : 'Stamp Snapshot'}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Save today&apos;s net worth &amp; baseline to your historical trend chart.
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void syncTransactions(true);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-900 disabled:opacity-40 transition"
                  >
                    <p className="text-xs font-semibold text-zinc-200">Full refresh</p>
                    <p className="text-[11px] text-zinc-500">
                      Clears Plaid cursors and re-downloads full transaction history.
                    </p>
                  </button>
                  {labAllowed && (
                    <Link
                      href="/lab"
                      onClick={() => setMoreMenuOpen(false)}
                      className="block w-full text-left px-3 py-2 rounded-lg hover:bg-amber-950/40 transition"
                    >
                      <p className="text-xs font-semibold text-amber-300">Operator Lab &amp; Investment Engine</p>
                      <p className="text-[11px] text-zinc-500">
                        401(k)/Fidelity Investment Engine, options shadow Playground, and RAG tax lab.
                      </p>
                    </Link>
                  )}
                  <div className="border-t border-zinc-800 my-1" />
                  <button
                    type="button"
                    disabled={isOpeningPortal}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void openBillingPortal();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-900 disabled:opacity-40 transition"
                  >
                    <p className="text-xs font-semibold text-zinc-300">
                      {isOpeningPortal ? 'Opening…' : 'Manage billing'}
                    </p>
                    <p className="text-[11px] text-zinc-500">Stripe subscription &amp; invoices.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void handleSignOut();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-950/30 transition"
                  >
                    <p className="text-xs font-semibold text-rose-300">Sign out</p>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="flex space-x-1 border-b border-zinc-800 pb-px">
          {[
            { id: 'dashboard', label: 'Command Center' },
            { id: 'balance-sheet', label: 'Balance Sheet' },
            { id: 'ledger', label: 'The Ledger' },
            { id: 'simulator', label: 'War Room' }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setTab(tab.id)}
              className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg transition ${
                currentTab === tab.id
                  ? 'bg-zinc-900 text-indigo-400 border-t border-l border-r border-zinc-800'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {auditReport && (
          <section className="bg-zinc-900 border border-indigo-500/40 rounded-xl p-6 space-y-4 shadow-lg shadow-indigo-500/5">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <h2 className="text-xl font-bold text-indigo-400">Gemini Pro Forensic Audit</h2>
              <button
                onClick={() => setAuditReport(null)}
                className="text-zinc-500 hover:text-zinc-300 text-sm font-mono"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              Not financial, tax, or investment advice. AI output can be wrong — verify before you act.
            </p>
            <div className="text-zinc-300 text-sm whitespace-pre-wrap leading-relaxed">
              {auditReport}
            </div>
          </section>
        )}

        {currentTab === 'dashboard' && (
          <div className="space-y-10">
            <ActionMovesStrip
              liquidCapital={liquidCapital}
              baselineTelemetry={baselineTelemetry}
              freshness={freshness}
              pendingCorrelations={survivalCorrelations.length}
              reauthItems={reauthItems}
              payoffAdvice={payoffAdvice}
              loanPaymentPrompts={loanPaymentPrompts}
              onReauthSuccess={(itemId) => {
                void handleReauthSuccess(itemId);
              }}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onJumpToBaseline={() => {
                document
                  .getElementById('baseline-matrix')
                  ?.scrollIntoView({ behavior: 'smooth' });
              }}
              onOpenBalanceSheet={() => setTab('balance-sheet')}
            />
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {userId && <NetWorthTrendChart userId={userId} refreshKey={refreshKey} />}
              <CashFlowCreepChart transactions={transactions} />
            </div>
            <SurvivalCorrelationPanel
              proposals={survivalCorrelations}
              onResolved={fetchDashboardData}
            />
            <AnomalyReviewPanel
              anomalies={anomalies}
              onResolved={fetchDashboardData}
              onAskAi={(prompt) => {
                setChatSeed(prompt);
                setIsChatOpen(true);
              }}
            />
            <TelemetryGrid
              accounts={accounts}
              transactions={transactions}
              burnBuckets={burnBuckets}
              burnTotal={burnTotal ?? undefined}
              burnSurvivalTotal={burnSurvivalTotal ?? undefined}
              burnCreepTotal={burnCreepTotal ?? undefined}
              burnTopMerchants={burnTopMerchants}
              onBucketClick={(bucketId) => setBurnBucketId(bucketId)}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              <TrueSavingsCard metrics={paycheckMetrics} />
              <TaxDragCard metrics={paycheckMetrics} />
              <SavingsRatioCard data={savingsRatio} />
              <SubscriptionAuditCard leaks={subscriptionLeaks} />
              <HouseholdCard
                onOpenSettings={() => setIsSettingsOpen(true)}
                refreshKey={refreshKey}
              />
            </div>
            <WealthMatrixChart fire={firePayload} />

            <BaselineMatrixSection
              baselineTelemetry={baselineTelemetry}
              liquidCapital={liquidCapital}
              sinkingFunds={sinkingFunds}
              freshness={freshness}
            />
          </div>
        )}

        {currentTab === 'balance-sheet' && (
          <div className="space-y-10">
            <ManualLiabilityCard
              onChanged={fetchDashboardData}
              marginalTaxBracketPct={profileSummary.marginal_tax_bracket}
              payoffAdvice={payoffAdvice}
              transactions={transactions}
            />
            
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Active Balance Sheet</h2>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Mark a linked loan Paid Off to drop it from this sheet even if the bank still reports the account.
                  </p>
                  {freshness?.latest_transaction_date && (
                    <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                      Latest synced transaction: {freshness.latest_transaction_date}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <PlaidLinkButton
                    linkType="investment"
                    buttonText="Connect Brokerage"
                    onSuccessAction={() => {
                      syncTransactions();
                      fetchDashboardData();
                    }}
                  />
                  <div className="text-right">
                    <span className="text-xs text-zinc-400 uppercase tracking-wider block">Total Net Worth</span>
                    <span className={`text-xl font-bold ${totalNetWorth >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${totalNetWorth.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>
              
              {accounts.length === 0 ? (
                <div className="border border-dashed border-zinc-800 rounded-xl p-8 text-center text-zinc-500">
                  No accounts linked yet. Click &apos;Connect Bank / Card&apos; to link via Plaid.
                </div>
              ) : (
                <div className="space-y-8">
                  {/* Liquid Capital */}
                  {depositoryAccounts.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider">Liquid Capital (Checking & Savings)</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {depositoryAccounts.map(acc => renderCard(acc, 'text-emerald-400'))}
                      </div>
                    </div>
                  )}

                  {/* Investment Capital */}
                  {investmentAccounts.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider">Wealth Engines (Brokerage & Retirement)</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {investmentAccounts.map(acc => renderCard(acc, 'text-indigo-400'))}
                      </div>
                    </div>
                  )}

                  {/* Liabilities */}
                  {(liabilityAccounts.length > 0 || paidOffLinkedLiabilities.length > 0) && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider">Revolving & Term Debt</h3>
                      {liabilityAccounts.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {liabilityAccounts.map(acc => renderCard(acc, 'text-rose-400', true))}
                        </div>
                      ) : (
                        <div className="border border-dashed border-zinc-800 rounded-xl p-6 text-center text-zinc-500 text-sm">
                          No active linked loans or credit lines. Paid-off accounts stay archived below.
                        </div>
                      )}
                      {paidOffLinkedLiabilities.length > 0 && (
                        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2.5">
                          <p className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                            Paid-Off Linked Loans ({paidOffLinkedLiabilities.length})
                          </p>
                          <div className="divide-y divide-zinc-800">
                            {paidOffLinkedLiabilities.map((acc) => {
                              const freed = Number(acc.freed_monthly_cashflow || 0);
                              return (
                                <div
                                  key={acc.id}
                                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div>
                                    <span className="font-semibold text-zinc-100">
                                      {acc.custom_name || acc.account_name}
                                    </span>
                                    {freed > 0 && (
                                      <span className="ml-2 text-emerald-400 font-mono">
                                        +${freed.toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo freed
                                      </span>
                                    )}
                                    {acc.paid_off_at && (
                                      <span className="ml-2 text-zinc-500 font-mono text-[10px]">
                                        paid off {String(acc.paid_off_at).slice(0, 10)}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={payoffBusyId === acc.id}
                                    onClick={() => void reactivateLinkedLoan(acc.id)}
                                    className="text-[11px] text-zinc-500 hover:text-indigo-300 transition disabled:opacity-50"
                                  >
                                    Restore to sheet
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {payoffTarget && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-zinc-900 border border-emerald-700/50 rounded-xl p-6 w-full max-w-md space-y-5 shadow-2xl">
              <div>
                <p className="text-xs font-mono uppercase text-emerald-400">Debt Eliminated</p>
                <h3 className="text-xl font-bold text-white mt-0.5">
                  Mark {payoffTarget.custom_name || payoffTarget.account_name} Paid Off
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  We&apos;ll set the balance to $0, drop it from Net Worth, and keep it archived even if the bank still syncs the closed account.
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
                    placeholder="e.g. 350"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Enter the payment you no longer make. Leave blank if you only want it off the sheet.
                </p>
              </div>
              <div className="flex gap-3 justify-end pt-2">
                <button
                  onClick={() => {
                    setPayoffTarget(null);
                    setFreedMonthlyInput('');
                  }}
                  className="px-4 py-2 text-sm font-semibold text-zinc-400 hover:text-white transition"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void markLinkedLoanPaidOff()}
                  disabled={payoffBusyId === payoffTarget.id}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-5 py-2 text-sm font-semibold rounded transition"
                >
                  Confirm Paid Off
                </button>
              </div>
            </div>
          </div>
        )}

        {currentTab === 'ledger' && (
          <RecentTransactionsPanel
            transactions={transactions}
            rules={classificationRules}
            onOverrideSaved={fetchDashboardData}
          />
        )}

        {currentTab === 'simulator' && (
          <CapitalSimulator
            initialLiquid={liquidCapital}
            initialDebt={totalDebt}
            monthlyBurn={
              Number(baselineTelemetry?.survival_matrix?.monthly_baseline_burn || 0) > 0
                ? Number(baselineTelemetry.survival_matrix.monthly_baseline_burn)
                : burnTotal != null && burnTotal > 0
                  ? burnTotal
                  : trailingBurn > 0
                    ? trailingBurn
                    : 0
            }
            emergencyMonths={profileSummary.target_emergency_months}
            annualGrowthRate={profileSummary.expected_return_pct / 100}
            targetYears={Math.max(
              1,
              profileSummary.target_retirement_age - profileSummary.current_age
            )}
          />
        )}

        <footer className="border-t border-zinc-800 pt-6 pb-2 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
          <span>Elite Capital Engine · Not financial advice</span>
          <LegalFooter />
        </footer>
      </div>

      <SettingsDrawer
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onSaved={fetchDashboardData}
      />

      <AuditChatDrawer 
        isOpen={isChatOpen} 
        onClose={() => {
          setIsChatOpen(false);
          setChatSeed(null);
        }}
        seedPrompt={chatSeed}
      />

      {burnBucketId && (
        <CategoryBurnDrawer
          bucketId={burnBucketId}
          transactions={transactions}
          accountNameByPlaidId={
            new Map(
              accounts.map((a: { plaid_account_id?: string; account_name?: string; custom_name?: string }) => [
                a.plaid_account_id || '',
                a.custom_name || a.account_name || 'Account',
              ])
            )
          }
          onClose={() => setBurnBucketId(null)}
          onOverrideSaved={() => {
            fetchDashboardData();
          }}
        />
      )}
    </main>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-500">Loading Command Center...</div>}>
      <DashboardContent />
    </Suspense>
  );
}