export type StatementHoldingDraft = {
  symbol: string | null;
  name: string;
  quantity: number | null;
  price: number | null;
  market_value: number;
};

export type StatementDraft = {
  account_label: string;
  as_of: string | null;
  holdings: StatementHoldingDraft[];
  holdings_sum: number;
  notes: string;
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
