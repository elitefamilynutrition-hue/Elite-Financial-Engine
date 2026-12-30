import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { loadUserFinancials } from '@/lib/data/user-financials';
import { computeSurvivalFloor } from '@/lib/analytics/survival-floor';
import { computeWealthQuota, institutionYtdFromProfile } from '@/lib/analytics/wealth-quota';
import { computeWealthQuotaNextSteps } from '@/lib/analytics/wealth-quota-next-steps';
import { computeTaxBreakEven } from '@/lib/tax/break-even';
import { aggregateCategoryBurn, detectAnomalies } from '@/lib/analytics/burn-aggregate';
import { computeSavingsRatio, detectSubscriptionLeaks } from '@/lib/analytics/savings-leak';
import { computeLiveNetWorth } from '@/lib/analytics/net-worth';
import { computeFireProjection } from '@/lib/analytics/fire-projection';
import { computePayoffAdvice } from '@/lib/analytics/payoff-advice';
import {
  accrueManualLoan,
  buildLoanPaymentPrompts,
  liveManualDebtTotal,
} from '@/lib/analytics/manual-loan';
import {
  summarizeBurnContributors,
  summarizeSurvivalContributors,
} from '@/lib/analytics/spend-breakdown';
import { computePaycheckMetrics } from '@/lib/analytics/paycheck-metrics';
import { loadPlaidItemHealth, toReauthItems } from '@/lib/plaid/item-health';
import { annotateTransactions } from '@/lib/analytics/classification';

/** Align with Category Burn dispute ledger (120d) + leak scan window. */
const RECENT_TX_DAYS = 120;
const RECENT_TX_LIMIT = 800;

export const dynamic = 'force-dynamic';

function positiveOrFallback(
  primary: number | string | null | undefined,
  fallback: number | string | null | undefined
): number {
  const p = Number(primary ?? 0);
  if (Number.isFinite(p) && p > 0) return p;
  const f = Number(fallback ?? 0);
  return Number.isFinite(f) && f > 0 ? f : 0;
}

/**
 * Session-scoped dashboard payload: accounts + recent txs + baseline telemetry.
 * recent_transactions are scoped to LIVE financial_accounts only (orphan Plaid
 * account_ids after re-link must not inflate Category Burn).
 */
export async function GET() {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const financials = await loadUserFinancials(user.id);
    const supabase = getServiceSupabase();

    const liveAccountIds = financials.accounts
      .map((a) => a.plaid_account_id)
      .filter(Boolean);
    const liveSet = new Set(liveAccountIds);

    const since = new Date();
    since.setDate(since.getDate() - RECENT_TX_DAYS);
    const sinceIso = since.toISOString().split('T')[0];

    let recentTx: Record<string, unknown>[] = [];
    const recentSelectWithSpend =
      'id, amount, category, user_category_override, user_spend_category, date, name, merchant_name, transaction_intent, is_internal_transfer, account_id, pending, user_intent_override, exclude_from_burn, override_reason, reimbursement_tx_id';
    const recentSelectLegacy =
      'id, amount, category, user_category_override, date, name, merchant_name, transaction_intent, is_internal_transfer, account_id, pending, user_intent_override, exclude_from_burn, override_reason, reimbursement_tx_id';

    if (liveAccountIds.length > 0) {
      const first = await supabase
        .from('transactions')
        .select(recentSelectWithSpend)
        .eq('user_id', user.id)
        .in('account_id', liveAccountIds)
        .gte('date', sinceIso)
        .order('date', { ascending: false })
        .limit(RECENT_TX_LIMIT);

      let data: Record<string, unknown>[] | null = (first.data || []) as Record<string, unknown>[];
      if (first.error && /user_spend_category/i.test(first.error.message || '')) {
        const fallback = await supabase
          .from('transactions')
          .select(recentSelectLegacy)
          .eq('user_id', user.id)
          .in('account_id', liveAccountIds)
          .gte('date', sinceIso)
          .order('date', { ascending: false })
          .limit(RECENT_TX_LIMIT);
        if (fallback.error) throw fallback.error;
        data = (fallback.data || []) as Record<string, unknown>[];
      } else if (first.error) {
        throw first.error;
      }

      recentTx = annotateTransactions(
        (data || []) as never,
        financials.classification,
        financials.accounts
      );
    }

    const quota = computeWealthQuota(financials.latestPaystub, {
      fallbackAnnualSalary: Number(financials.profile?.annual_gross_salary || 0),
      institutionYtd: institutionYtdFromProfile(financials.profile),
    });

    const stub = financials.latestPaystub;
    const periodEmployee =
      Number(stub?.pre_tax_401k || 0) + Number(stub?.post_tax_roth_401k || 0);
    const nextSteps = computeWealthQuotaNextSteps({
      quota,
      age: financials.profile?.current_age,
      ytdEmployeeDeferrals: positiveOrFallback(
        financials.profile?.retirement_ytd_employee,
        stub?.ytd_employee_deferrals
      ),
      ytdHsa: positiveOrFallback(financials.profile?.retirement_ytd_hsa, stub?.ytd_hsa),
      periodEmployeeDeferral: periodEmployee,
      periodHsa: Number(stub?.hsa_contribution || 0),
      healthPlanType: financials.profile?.health_plan_type as string | null | undefined,
      dependentsCount: Number(financials.profile?.dependents_count || 0),
      megaBackdoorEligible: Boolean(financials.profile?.mega_backdoor_eligible),
      traditionalIraBalance: financials.profile?.traditional_ira_balance,
    });

    const taxBreakEven = computeTaxBreakEven({
      stub,
      annualGrossSalary: financials.profile?.annual_gross_salary,
      annualBonus: financials.profile?.annual_bonus_target,
      filingStatus: financials.profile?.relationship_status,
      stateOfResidence: financials.profile?.state_of_residence as string | null | undefined,
      city: financials.profile?.city as string | null | undefined,
      postalCode: financials.profile?.postal_code as string | null | undefined,
      priorYearFederalTax: financials.profile?.prior_year_federal_tax,
      priorYearAgi: financials.profile?.prior_year_agi,
    });

    // Persisted "not related" answers — table may be missing until migration applied.
    let correlationDismissals: { outflowId: string; creditId: string | null }[] = [];
    const { data: dismissRows, error: dismissErr } = await supabase
      .from('survival_correlation_dismissals')
      .select('outflow_tx_id, credit_tx_id')
      .eq('user_id', user.id);
    if (!dismissErr && dismissRows) {
      correlationDismissals = dismissRows.map((r) => ({
        outflowId: r.outflow_tx_id as string,
        creditId: (r.credit_tx_id as string | null) ?? null,
      }));
    }

    const survival = computeSurvivalFloor({
      transactions: financials.transactions,
      sinkingFunds: financials.sinkingFunds,
      targetMonths: Number(financials.profile?.target_emergency_months || 0) || null,
      dismissals: correlationDismissals,
      rules: financials.classification.rules,
      reimbursements: financials.classification.reimbursements,
    });

    const burn = aggregateCategoryBurn(recentTx as never, liveSet, 30, {
      rules: financials.classification.rules,
      reimbursements: financials.classification.reimbursements,
    });
    const anomalies = detectAnomalies(recentTx as never, liveSet);
    const savings = computeSavingsRatio(recentTx as never, 30);
    const leaks = detectSubscriptionLeaks(recentTx as never, 120);
    const paycheckMetrics = computePaycheckMetrics(financials.latestPaystub);
    const plaidHealth = await loadPlaidItemHealth(supabase, user.id);
    const nw = computeLiveNetWorth(financials.accounts);
    const activeManualDebts = financials.manualAccounts.filter(
      (a) =>
        (a.status || 'active') !== 'paid_off' && accrueManualLoan(a).live_balance > 0
    );
    const paidOffManualDebts = financials.manualAccounts.filter(
      (a) => a.status === 'paid_off'
    );
    const paidOffLinkedDebts = financials.accounts.filter((a) => {
      const type = (a.account_type || '').toLowerCase();
      return (type === 'credit' || type === 'loan') && (a.status || 'active') === 'paid_off';
    });
    const manualDebtTotal = liveManualDebtTotal(financials.manualAccounts);
    const totalDebt = nw.revolvingDebt + manualDebtTotal;
    const totalNetWorth = nw.liquidCapital + nw.investmentCapital - totalDebt;

    const currentAge = Number(financials.profile?.current_age || 35);
    const targetRetirementAge = Number(financials.profile?.target_retirement_age || 55);
    const yearsToRetirement = Math.max(1, targetRetirementAge - currentAge);

    const payoffAdvice = computePayoffAdvice({
      paidOffAccounts: [
        ...paidOffManualDebts.map((a) => ({
          id: a.id,
          account_name: a.account_name,
          freed_monthly_cashflow: Number(a.freed_monthly_cashflow ?? a.minimum_payment ?? 0),
          paid_off_at: a.paid_off_at ?? null,
        })),
        ...paidOffLinkedDebts.map((a) => ({
          id: a.id,
          account_name: a.custom_name || a.account_name,
          freed_monthly_cashflow: Number(a.freed_monthly_cashflow || 0),
          paid_off_at: a.paid_off_at ?? null,
        })),
      ],
      activeDebts: activeManualDebts.map((a) => ({
        id: a.id,
        account_name: a.account_name,
        current_balance: accrueManualLoan(a).live_balance,
        interest_rate: Number(a.interest_rate || 0),
        minimum_payment: Number(a.minimum_payment || 0),
      })),
      liquidCapital: nw.liquidCapital,
      survivalFloor: survival.survival_floor,
      wealthQuotaRemainingMonthly: quota.remaining_monthly,
      yearsToRetirement,
      expectedReturnPct: 8,
    });

    const survivalBreakdown = summarizeSurvivalContributors(financials.transactions as never, {
      sinkingFunds: financials.sinkingFunds,
      rules: financials.classification.rules,
      reimbursements: financials.classification.reimbursements,
    });
    const burnBreakdown = summarizeBurnContributors(recentTx as never, {
      windowDays: 30,
      rules: financials.classification.rules,
      reimbursements: financials.classification.reimbursements,
    });

    // Combine upstream paycheck retirement contributions (401k + match + HSA)
    // with after-tax bank savings so paystub & YTD updates flow straight into FIRE.
    const afterTaxAnnualSavings =
      savings.monthly_savings > 0 ? savings.monthly_savings * 12 : 0;
    const annualContribution = Math.round(
      quota.credited_annual + afterTaxAnnualSavings
    );

    const fire = computeFireProjection({
      currentNetWorth: totalNetWorth,
      investedCapital: nw.investmentCapital,
      monthlyBurn: survival.monthly_burn_rate,
      safeWithdrawalRatePct: Number(financials.profile?.safe_withdrawal_rate || 4),
      inflationPct: Number(financials.profile?.expected_inflation_rate || 3),
      currentAge,
      targetRetirementAge,
      annualContribution,
      useRealReturns: false,
    });

    const sinkingSummary = (financials.sinkingFunds || []).map((f, idx) => ({
      id: idx,
      target_amount: Number(f.target_amount || 0),
      recurring_schedule: f.recurring_schedule || 'Annual',
    }));

    const { data: sinkingNamed } = await supabase
      .from('sinking_funds')
      .select('id, fund_name, target_amount, recurring_schedule, due_date')
      .eq('user_id', user.id)
      .order('due_date', { ascending: true });

    const latestTxDate =
      recentTx.length > 0 && typeof recentTx[0]?.date === 'string'
        ? (recentTx[0].date as string)
        : null;

    return NextResponse.json({
      status: 'SUCCESS',
      user_id: user.id,
      freshness: {
        computed_at: new Date().toISOString(),
        latest_transaction_date: latestTxDate,
        latest_paystub_date: stub?.pay_date ?? null,
        latest_plaid_sync_at:
          plaidHealth
            .map((row) => row.last_synced_at)
            .filter((value): value is string => Boolean(value))
            .sort()
            .at(-1) ?? null,
        institution_ytd_as_of:
          (financials.profile?.retirement_ytd_as_of as string | null | undefined) ?? null,
        institution_ytd_source:
          (financials.profile?.retirement_ytd_source as string | null | undefined) ?? null,
      },
      plaid_health: plaidHealth,
      items_requiring_reauth: toReauthItems(plaidHealth),
      paycheck_metrics: paycheckMetrics,
      accounts: financials.accounts,
      recent_transactions: recentTx || [],
      classification_rules: financials.classification.rules,
      reimbursements: financials.classification.reimbursements,
      burn: {
        window_days: 30,
        operational_burn: burn.operationalBurn,
        buckets: burn.buckets,
        survival_total: burnBreakdown.survival_total,
        creep_total: burnBreakdown.creep_total,
        top_merchants: burnBreakdown.contributors,
      },
      anomalies,
      sinking_funds: sinkingNamed || sinkingSummary,
      savings_ratio: savings,
      subscription_leaks: leaks,
      fire: {
        fire_target: fire.fireTarget,
        fire_multiplier: fire.fireMultiplier,
        annual_burn: fire.annualBurn,
        progress_pct: fire.progressPct,
        is_on_pace: fire.isOnPace,
        pace_reason: fire.paceReason,
        series: fire.series,
        effective_return_pct: fire.effectiveReturnPct,
        real_return_pct: fire.realReturnPct,
        nominal_return_pct: fire.nominalReturnPct,
        terminal_projected: fire.terminalProjected,
        swr_pct: Number(financials.profile?.safe_withdrawal_rate || 4),
        inflation_pct: Number(financials.profile?.expected_inflation_rate || 3),
        annual_contribution: annualContribution,
        current_age: currentAge,
        target_retirement_age: targetRetirementAge,
        current_nw: totalNetWorth,
        invested_capital: nw.investmentCapital,
      },
      net_worth: {
        ...nw,
        manualDebt: manualDebtTotal,
        totalDebt,
        netWorth: totalNetWorth,
      },
      manual_accounts: financials.manualAccounts,
      loan_payment_prompts: buildLoanPaymentPrompts(
        financials.manualAccounts,
        recentTx as never
      ),
      payoff_advice: payoffAdvice,
      profile_summary: {
        target_emergency_months: Number(financials.profile?.target_emergency_months || 6),
        current_age: currentAge,
        target_retirement_age: targetRetirementAge,
        marginal_tax_bracket: Number(financials.profile?.marginal_tax_bracket || 24),
        expected_return_pct: 8,
      },
      telemetry: {
        wealth_quota: {
          gross_target: quota.target_annual,
          gross_monthly_target: quota.target_monthly,
          upstream_credited: quota.credited_annual,
          remaining_annual_requirement: quota.remaining_annual,
          remaining_monthly_requirement: quota.remaining_monthly,
          periods_per_year: quota.periods_per_year,
          net_monthly_inflow: quota.net_monthly_inflow,
          credited_source: quota.credited_source,
          employee_credited: quota.employee_credited_annual,
          employer_credited: quota.employer_credited_annual,
          hsa_credited: quota.hsa_credited_annual,
          institution_source: quota.institution_source,
          institution_as_of: quota.institution_as_of,
        },
        survival_matrix: {
          target_months: survival.target_months,
          window_days: survival.window_days,
          survival_spend: survival.survival_spend,
          base_monthly_burn: survival.base_monthly_burn,
          monthly_sinking_pad: survival.monthly_sinking_pad,
          monthly_baseline_burn: survival.monthly_burn_rate,
          required_emergency_floor: survival.survival_floor,
          gross_survival_spend: survival.gross_survival_spend,
          credit_netted: survival.credit_netted,
          insurance_suppressed: survival.insurance_suppressed,
          insurance_pad_active: survival.insurance_pad_active,
          top_merchants: survivalBreakdown.contributors,
        },
        survival_correlations: survival.correlation_groups,
        survival_correlation_pairs: survival.proposals,
        wealth_quota_meta: {
          rate_pct: 20,
          gross_annual: quota.gross_annual,
          credited_monthly: quota.credited_monthly,
          target_monthly: quota.target_monthly,
          credited_source: quota.credited_source,
          months_remaining_in_year: quota.months_remaining_in_year,
          progress_pct:
            quota.target_annual > 0
              ? Math.min(100, (quota.credited_annual / quota.target_annual) * 100)
              : 0,
        },
        wealth_quota_limits: {
          tax_year: nextSteps.limits.tax_year,
          employee_401k_cap: nextSteps.employee_401k_cap,
          employee_401k_ytd: nextSteps.limits.employee_401k.ytd,
          employee_401k_remaining: nextSteps.limits.employee_401k.remaining,
          employee_401k_progress_pct:
            nextSteps.employee_401k_cap > 0
              ? Math.min(
                  100,
                  (nextSteps.limits.employee_401k.ytd / nextSteps.employee_401k_cap) * 100
                )
              : 0,
          hsa_cap: nextSteps.limits.hsa?.limit ?? null,
          hsa_remaining: nextSteps.limits.hsa?.remaining ?? null,
          ira_cap: nextSteps.limits.ira.limit,
          note: nextSteps.limits.note,
        },
        wealth_quota_next_steps: {
          quota_exceeds_401k_cap: nextSteps.quota_exceeds_401k_cap,
          maxable_tax_advantaged: nextSteps.maxable_tax_advantaged,
          overflow_to_taxable_path: nextSteps.overflow_to_taxable_path,
          projected_401k_max_date: nextSteps.projected_401k_max_date,
          next_vehicle: nextSteps.next_vehicle,
          next_vehicle_label: nextSteps.next_vehicle_label,
          monthly_redirect_after_max: nextSteps.monthly_redirect_after_max,
          headline: nextSteps.headline,
          body: nextSteps.body,
        },
        tax_break_even: {
          tax_year: taxBreakEven.tax_year,
          using_ytd: taxBreakEven.using_ytd,
          liability_annual: taxBreakEven.liability_annual,
          federal_liability: taxBreakEven.federal_liability,
          state_liability: taxBreakEven.state_liability,
          local_liability: taxBreakEven.local_liability,
          state_modeled: taxBreakEven.state_modeled,
          local_modeled: taxBreakEven.local_modeled,
          state_note: taxBreakEven.state_note,
          local_note: taxBreakEven.local_note,
          taxable_income_est: taxBreakEven.taxable_income_est,
          marginal_bracket_pct: taxBreakEven.marginal_bracket_pct,
          withheld_ytd_est: taxBreakEven.withheld_ytd_est,
          withheld_projected_eoy: taxBreakEven.withheld_projected_eoy,
          gap_to_break_even: taxBreakEven.gap_to_break_even,
          extra_per_paycheck: taxBreakEven.extra_per_paycheck,
          periods_remaining_est: taxBreakEven.periods_remaining_est,
          on_track: taxBreakEven.on_track,
          safe_harbor_target: taxBreakEven.safe_harbor_target,
          safe_harbor_met_projected: taxBreakEven.safe_harbor_met_projected,
          headline: taxBreakEven.headline,
          body: taxBreakEven.body,
          note: taxBreakEven.note,
        },
      },
    });
  } catch (error) {
    return toErrorResponse(error, 'dashboard');
  }
}
