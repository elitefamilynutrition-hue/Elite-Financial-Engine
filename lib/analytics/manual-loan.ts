/**
 * Offline-loan math: simple daily interest (APR/365) plus monthly payment
 * verification against checking debits and the stored due day.
 */

export interface ManualLoanLike {
  id?: string;
  account_name?: string | null;
  institution_name?: string | null;
  current_balance?: number | string | null;
  interest_rate?: number | string | null;
  minimum_payment?: number | string | null;
  due_date_day?: number | string | null;
  status?: string | null;
  balance_as_of?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  last_payment_on?: string | null;
  last_verified_cycle?: string | null;
  payment_prompt_snoozed_until?: string | null;
}

export interface LoanPaymentTx {
  id?: string;
  date?: string | null;
  amount?: number | string | null;
  name?: string | null;
  merchant_name?: string | null;
  pending?: boolean | null;
}

export interface AccruedLoanBalance {
  principal: number;
  daily_interest: number;
  days_accrued: number;
  accrued_interest: number;
  live_balance: number;
  as_of: string;
}

export interface LoanPaymentMatch {
  transaction_id: string | null;
  date: string;
  amount: number;
  label: string;
}

export interface LoanPaymentPrompt {
  account_id: string;
  account_name: string;
  due_date: string | null;
  due_day: number | null;
  payment_amount: number;
  cycle: string;
  status: 'needs_due_day' | 'upcoming' | 'due' | 'overdue' | 'verified' | 'snoozed';
  days_until_due: number | null;
  match: LoanPaymentMatch | null;
  live_balance: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isoDate(value: Date | string = new Date()): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export function cycleKey(iso: string): string {
  return isoDate(iso).slice(0, 7);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${isoDate(fromIso)}T00:00:00Z`);
  const to = Date.parse(`${isoDate(toIso)}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

export function addDays(iso: string, days: number): string {
  const ms = Date.parse(`${isoDate(iso)}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function clampDueDay(year: number, monthIndex0: number, dueDay: number): number {
  const last = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  return Math.min(Math.max(1, Math.round(dueDay)), last);
}

export function dueDateForMonth(year: number, monthIndex0: number, dueDay: number): string {
  const day = clampDueDay(year, monthIndex0, dueDay);
  const month = String(monthIndex0 + 1).padStart(2, '0');
  return `${year}-${month}-${String(day).padStart(2, '0')}`;
}

export function balanceAsOfDate(account: ManualLoanLike): string {
  return isoDate(account.balance_as_of || account.updated_at || account.created_at || new Date());
}

export function accrueManualLoan(
  account: ManualLoanLike,
  asOf: string = isoDate()
): AccruedLoanBalance {
  const asOfDate = isoDate(asOf);
  const principal = Math.max(0, Number(account.current_balance || 0));
  const paidOff = (account.status || 'active') === 'paid_off' || principal <= 0;
  const from = balanceAsOfDate(account);
  const days = paidOff ? 0 : daysBetween(from, asOfDate);
  const apr = Math.max(0, Number(account.interest_rate || 0));
  const daily = paidOff ? 0 : principal * (apr / 100) / 365;
  const accrued = paidOff ? 0 : daily * days;

  return {
    principal: round2(principal),
    daily_interest: round2(daily),
    days_accrued: days,
    accrued_interest: round2(accrued),
    live_balance: round2(principal + accrued),
    as_of: asOfDate,
  };
}

export function liveManualDebtTotal(accounts: ManualLoanLike[], asOf: string = isoDate()): number {
  return round2(
    accounts
      .filter((a) => (a.status || 'active') !== 'paid_off')
      .reduce((sum, account) => sum + accrueManualLoan(account, asOf).live_balance, 0)
  );
}

function haystack(tx: LoanPaymentTx): string {
  return `${tx.name || ''} ${tx.merchant_name || ''}`.toLowerCase();
}

function tokensFor(account: ManualLoanLike): string[] {
  const raw = `${account.institution_name || ''} ${account.account_name || ''}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !['loan', 'auto', 'card', 'payment'].includes(token));
  return [...new Set(raw)];
}

export function findLoanPaymentMatch(
  account: ManualLoanLike,
  transactions: LoanPaymentTx[],
  dueDate: string | null,
  asOf: string = isoDate()
): LoanPaymentMatch | null {
  const payment = Number(account.minimum_payment || 0);
  if (payment <= 0) return null;

  const windowStart = dueDate ? addDays(dueDate, -10) : addDays(asOf, -40);
  const windowEnd = dueDate ? addDays(dueDate, 12) : asOf;
  const slack = Math.max(15, payment * 0.08);
  const tokens = tokensFor(account);

  const scored = transactions
    .filter((tx) => !tx.pending)
    .map((tx) => {
      const date = isoDate(tx.date || '');
      const amount = Number(tx.amount || 0);
      if (!date || amount <= 0) return null;
      if (date < windowStart || date > windowEnd) return null;
      if (Math.abs(amount - payment) > slack) return null;

      const blob = haystack(tx);
      const tokenHits = tokens.filter((token) => blob.includes(token)).length;
      const amountScore = 1 - Math.abs(amount - payment) / Math.max(payment, 1);
      const score = tokenHits * 3 + amountScore;
      return {
        score,
        tokenHits,
        match: {
          transaction_id: tx.id ? String(tx.id) : null,
          date,
          amount: round2(amount),
          label: String(tx.merchant_name || tx.name || 'Matched debit'),
        } satisfies LoanPaymentMatch,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .sort((a, b) => b.score - a.score || b.match.date.localeCompare(a.match.date));

  if (scored.length === 0) return null;
  // Prefer a named lender hit; otherwise accept a unique amount match in the window.
  if (scored[0].tokenHits > 0 || scored.length === 1) return scored[0].match;
  return scored[0].match;
}

export function lastMatchedPayment(
  account: ManualLoanLike,
  transactions: LoanPaymentTx[]
): LoanPaymentMatch | null {
  return findLoanPaymentMatch(account, transactions, null, isoDate());
}

export function suggestDueDayFromHistory(
  account: ManualLoanLike,
  transactions: LoanPaymentTx[]
): number | null {
  const last = lastMatchedPayment(account, transactions);
  if (!last) return null;
  const day = Number(last.date.slice(8, 10));
  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : null;
}

export function buildLoanPaymentPrompt(
  account: ManualLoanLike,
  transactions: LoanPaymentTx[],
  asOf: string = isoDate()
): LoanPaymentPrompt | null {
  if ((account.status || 'active') === 'paid_off') return null;
  const live = accrueManualLoan(account, asOf);
  if (live.live_balance <= 0 || !account.id) return null;

  const today = isoDate(asOf);
  const cycle = cycleKey(today);
  const dueDayRaw = Number(account.due_date_day || 0);
  const dueDay = dueDayRaw >= 1 && dueDayRaw <= 31 ? dueDayRaw : null;
  const payment = Math.max(0, Number(account.minimum_payment || 0));
  const year = Number(today.slice(0, 4));
  const monthIndex0 = Number(today.slice(5, 7)) - 1;
  const dueDate = dueDay ? dueDateForMonth(year, monthIndex0, dueDay) : null;
  const match = findLoanPaymentMatch(account, transactions, dueDate, today);
  const snoozedUntil = account.payment_prompt_snoozed_until
    ? isoDate(account.payment_prompt_snoozed_until)
    : null;

  let status: LoanPaymentPrompt['status'] = 'upcoming';
  if (!dueDay) status = 'needs_due_day';
  else if (account.last_verified_cycle === cycle) status = 'verified';
  else if (snoozedUntil && snoozedUntil > today) status = 'snoozed';
  else if (dueDate && today > dueDate) status = 'overdue';
  else if (dueDate && today === dueDate) status = 'due';

  return {
    account_id: String(account.id),
    account_name: String(account.account_name || 'Loan'),
    due_date: dueDate,
    due_day: dueDay,
    payment_amount: payment,
    cycle,
    status,
    days_until_due: dueDate ? daysBetween(today, dueDate) : null,
    match,
    live_balance: live.live_balance,
  };
}

export function buildLoanPaymentPrompts(
  accounts: ManualLoanLike[],
  transactions: LoanPaymentTx[],
  asOf: string = isoDate()
): LoanPaymentPrompt[] {
  return accounts
    .map((account) => buildLoanPaymentPrompt(account, transactions, asOf))
    .filter((prompt): prompt is LoanPaymentPrompt => Boolean(prompt));
}
