export type StatementHoldingDraft = {
  symbol: string | null;
  name: string;
  quantity: number | null;
  price: number | null;
  market_value: number;
  cost_basis: number | null;
};

export type StatementPerformance = {
  beginning_value: number | null;
  ending_value: number | null;
  employee_contributions: number | null;
  employer_contributions: number | null;
  deposits: number | null;
  deposits_ytd: number | null;
  withdrawals: number | null;
  market_change: number | null;
  market_change_ytd: number | null;
  personal_return_pct: number | null;
  cost_basis: number | null;
  unrealized_gain: number | null;
  dividends: number | null;
  vested_balance: number | null;
  period_label: string | null;
};

export type StatementDraft = {
  account_label: string;
  as_of: string | null;
  holdings: StatementHoldingDraft[];
  holdings_sum: number;
  notes: string;
  performance: StatementPerformance;
};

function money(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function qty(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function optionalMoney(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function emptyPerformance(): StatementPerformance {
  return {
    beginning_value: null,
    ending_value: null,
    employee_contributions: null,
    employer_contributions: null,
    deposits: null,
    deposits_ytd: null,
    withdrawals: null,
    market_change: null,
    market_change_ytd: null,
    personal_return_pct: null,
    cost_basis: null,
    unrealized_gain: null,
    dividends: null,
    vested_balance: null,
    period_label: null,
  };
}

export function normalizePerformance(raw: unknown): StatementPerformance {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const period = String(item.period_label || '').trim();
  return {
    beginning_value: optionalMoney(item.beginning_value),
    ending_value: optionalMoney(item.ending_value),
    employee_contributions: optionalMoney(item.employee_contributions),
    employer_contributions: optionalMoney(item.employer_contributions),
    deposits: optionalMoney(item.deposits),
    deposits_ytd: optionalMoney(item.deposits_ytd),
    withdrawals: optionalMoney(item.withdrawals),
    market_change: optionalMoney(item.market_change),
    market_change_ytd: optionalMoney(item.market_change_ytd),
    personal_return_pct: optionalMoney(item.personal_return_pct),
    cost_basis: optionalMoney(item.cost_basis),
    unrealized_gain: optionalMoney(item.unrealized_gain),
    dividends: optionalMoney(item.dividends),
    vested_balance: optionalMoney(item.vested_balance),
    period_label: period || null,
  };
}

export function normalizeStatementDraft(raw: Record<string, unknown>): StatementDraft {
  const rows = Array.isArray(raw.holdings) ? raw.holdings : [];
  const holdings: StatementHoldingDraft[] = rows
    .map((row) => {
      const item = (row || {}) as Record<string, unknown>;
      const name = String(item.name || item.fund || item.description || '').trim();
      const symbol = String(item.symbol || item.ticker || '').trim().toUpperCase() || null;
      const market_value = money(item.market_value ?? item.value ?? item.amount);
      if (!name && !symbol && market_value <= 0) return null;
      return {
        symbol,
        name: name || symbol || 'Unnamed holding',
        quantity: qty(item.quantity ?? item.shares),
        price: qty(item.price),
        market_value,
        cost_basis: optionalMoney(item.cost_basis),
      };
    })
    .filter((row): row is StatementHoldingDraft => Boolean(row));

  const holdings_sum = holdings.reduce((sum, row) => sum + Math.max(0, row.market_value), 0);
  const asOf = String(raw.as_of || raw.statement_date || '').trim();
  return {
    account_label: String(raw.account_label || raw.account_name || '').trim(),
    as_of: /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null,
    holdings,
    holdings_sum: Math.round(holdings_sum * 100) / 100,
    notes: String(raw.notes || '').trim(),
    performance: normalizePerformance(raw.performance),
  };
}

export function statementBalanceMismatch(
  holdingsSum: number,
  accountBalance: number,
  tolerancePct = 0.08
): boolean {
  if (!(accountBalance > 0) || !(holdingsSum > 0)) return true;
  return Math.abs(holdingsSum - accountBalance) / accountBalance > tolerancePct;
}
