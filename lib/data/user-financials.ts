import { getServiceSupabase } from '@/lib/supabase-admin';
import { annotateTransactions } from '@/lib/analytics/classification';
import { loadClassificationState } from '@/lib/data/classification-state';
import type { ClassificationState } from '@/lib/analytics/classification';

/**
 * One loader for everything the analytics need, always scoped to a single
 * tenant. Every service-role read in the app should come through here or be
 * filtered by `user_id` at the call site — never fetched unscoped.
 */

export interface FinancialAccount {
  id: string;
  user_id: string;
  plaid_account_id: string;
  account_name: string;
  custom_name: string | null;
  account_type: string;
  account_subtype: string | null;
  current_balance: number | string | null;
  available_balance: number | string | null;
  currency_code: string | null;
  exclude_from_net_worth?: boolean | null;
  status?: string | null;
  paid_off_at?: string | null;
  freed_monthly_cashflow?: number | string | null;
}

export interface ManualAccount {
  id: string;
  user_id: string;
  account_name: string;
  institution_name: string | null;
  current_balance: number | string | null;
  interest_rate: number | string | null;
  minimum_payment: number | string | null;
  due_date_day?: number | string | null;
  status?: string | null;
  paid_off_at?: string | null;
  freed_monthly_cashflow?: number | string | null;
  balance_as_of?: string | null;
  last_payment_on?: string | null;
  last_verified_cycle?: string | null;
  last_matched_tx_id?: string | null;
  payment_prompt_snoozed_until?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface TransactionRow {
  id: string;
  user_id: string | null;
  account_id: string;
  plaid_transaction_id: string;
  name: string | null;
  merchant_name: string | null;
  amount: number | string | null;
  date: string | null;
  category: string | null;
  user_category_override?: string | null;
  user_spend_category?: string | null;
  pending: boolean | null;
  transaction_intent: string | null;
  is_internal_transfer: boolean | null;
  user_intent_override?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  reimbursement_tx_id?: string | null;
}

export interface FinancialProfile {
  user_id: string;
  current_age: number | null;
  target_retirement_age: number | null;
  annual_gross_salary: number | string | null;
  annual_bonus_target: number | string | null;
  target_emergency_months: number | string | null;
  marginal_tax_bracket: number | string | null;
  relationship_status: string | null;
  retirement_ytd_employee?: number | string | null;
  retirement_ytd_employer?: number | string | null;
  retirement_ytd_hsa?: number | string | null;
  retirement_ytd_as_of?: string | null;
  retirement_ytd_source?: string | null;
  prior_year_federal_tax?: number | string | null;
  prior_year_agi?: number | string | null;
  health_plan_type?: string | null;
  mega_backdoor_eligible?: boolean | null;
  traditional_ira_balance?: number | string | null;
  dependents_count?: number | null;
  state_of_residence?: string | null;
  city?: string | null;
  postal_code?: string | null;
  [key: string]: unknown;
}

export interface PaystubRecord {
  id: string;
  user_id: string;
  pay_date: string;
  pay_period_start: string | null;
  pay_period_end: string | null;
  gross_pay: number | string | null;
  net_pay: number | string | null;
  pre_tax_401k: number | string | null;
  post_tax_roth_401k: number | string | null;
  hsa_contribution: number | string | null;
  employer_401k_match: number | string | null;
  healthcare_premiums: number | string | null;
  other_deductions: number | string | null;
  federal_tax_withheld: number | string | null;
  state_tax_withheld: number | string | null;
  local_tax_withheld?: number | string | null;
  fica_medicare_tax: number | string | null;
  ytd_employee_deferrals?: number | string | null;
  ytd_employer_match?: number | string | null;
  ytd_hsa?: number | string | null;
  ytd_gross_pay?: number | string | null;
  ytd_federal_tax_withheld?: number | string | null;
  ytd_state_tax_withheld?: number | string | null;
  ytd_local_tax_withheld?: number | string | null;
  ytd_pre_tax_401k?: number | string | null;
  ytd_healthcare_premiums?: number | string | null;
}

export interface UserFinancials {
  accounts: FinancialAccount[];
  manualAccounts: ManualAccount[];
  transactions: TransactionRow[];
  sinkingFunds: {
    fund_name?: string | null;
    target_amount: number | string | null;
    recurring_schedule: string | null;
  }[];
  profile: FinancialProfile | null;
  latestPaystub: PaystubRecord | null;
  classification: ClassificationState;
}

export const TRANSACTION_LOOKBACK_DAYS = 180;

/**
 * Loads the tenant's balance sheet plus the trailing transaction window.
 * `transactions` is read in a paginated loop so a long history cannot blow up
 * a single response.
 */
export async function loadUserFinancials(userId: string): Promise<UserFinancials> {
  if (!userId) {
    throw new Error('loadUserFinancials requires a userId.');
  }

  const supabase = getServiceSupabase();

  const since = new Date();
  since.setDate(since.getDate() - TRANSACTION_LOOKBACK_DAYS);
  const sinceIso = since.toISOString().split('T')[0];

  const [accountsRes, manualRes, sinkingRes, profileRes, paystubRes] = await Promise.all([
    supabase.from('financial_accounts').select('*').eq('user_id', userId),
    supabase.from('manual_accounts').select('*').eq('user_id', userId),
    supabase
      .from('sinking_funds')
      .select('fund_name, target_amount, recurring_schedule')
      .eq('user_id', userId),
    supabase.from('user_financial_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('paystub_records')
      .select('*')
      .eq('user_id', userId)
      .order('pay_date', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const accounts = (accountsRes.data || []) as FinancialAccount[];
  const accountIds = accounts.map((account) => account.plaid_account_id).filter(Boolean);

  const rawTransactions = accountIds.length > 0 ? await fetchTransactions(userId, accountIds, sinceIso) : [];
  const classification = await loadClassificationState(userId);
  const transactions = annotateTransactions(rawTransactions, classification, accounts);

  return {
    accounts,
    manualAccounts: (manualRes.data || []) as ManualAccount[],
    transactions,
    sinkingFunds: sinkingRes.data || [],
    profile: (profileRes.data as FinancialProfile | null) ?? null,
    latestPaystub: (paystubRes.data as PaystubRecord | null) ?? null,
    classification,
  };
}

/**
 * Fetches transactions scoped by `user_id` when the column exists, and by the
 * tenant's Plaid account ids as a belt-and-braces fallback for older rows that
 * were written before `user_id` was added.
 */
async function fetchTransactions(
  userId: string,
  accountIds: string[],
  sinceIso: string
): Promise<TransactionRow[]> {
  const supabase = getServiceSupabase();
  const pageSize = 1000;
  const rows: TransactionRow[] = [];

  for (let page = 0; page < 20; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .in('account_id', accountIds)
      .gte('date', sinceIso)
      .order('date', { ascending: false })
      .range(from, to);

    if (error) throw error;
    if (!data || data.length === 0) break;

    rows.push(...(data as TransactionRow[]));
    if (data.length < pageSize) break;
  }

  // Defensive: drop anything that somehow belongs to another tenant.
  return rows.filter((row) => !row.user_id || row.user_id === userId);
}

export function accountById(accounts: FinancialAccount[]): Map<string, FinancialAccount> {
  return new Map(accounts.map((account) => [account.plaid_account_id, account]));
}
