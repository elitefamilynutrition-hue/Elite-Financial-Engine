import { getServiceSupabase } from '@/lib/supabase-admin';
import { getFinnhubQuotes, type FinnhubQuote } from '@/lib/lab/finnhub';

export type HoldingRow = {
  id: string;
  symbol: string | null;
  name: string | null;
  quantity: number;
  institution_value: number;
  institution_price: number | null;
  cost_basis: number | null;
  security_type: string | null;
  account_id: string;
};

export type PolicyWeights = {
  label: string;
  equity_pct: number;
  bonds_pct: number;
  cash_pct: number;
  other_pct: number;
  notes: string;
};

export type AllocationBucket = 'equity' | 'bonds' | 'cash' | 'other';

function bucketFor(symbol: string | null, securityType: string | null): AllocationBucket {
  const sym = (symbol || '').toUpperCase();
  const t = (securityType || '').toLowerCase();
  if (/bnd|agg|tlt|ief|shy|lqd|tip|vcsh|vcit|govt|bond/i.test(sym) || t.includes('fixed')) {
    return 'bonds';
  }
  if (/money|cash|sweep/i.test(t) || sym === 'SPAXX' || sym === 'FDRXX') return 'cash';
  if (/etf|equity|stock|adr|mutual/i.test(t) || sym) return 'equity';
  return 'other';
}

export async function loadHoldingsBook(userId: string): Promise<{
  holdings: HoldingRow[];
  total_value: number;
  by_bucket: Record<AllocationBucket, number>;
  weights: Record<AllocationBucket, number>;
}> {
  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from('investment_holdings')
    .select(
      'id, symbol, name, quantity, institution_value, institution_price, cost_basis, security_type, account_id'
    )
    .eq('user_id', userId)
    .order('institution_value', { ascending: false });

  if (error) throw error;

  const holdings: HoldingRow[] = (data || []).map((h) => ({
    id: h.id as string,
    symbol: (h.symbol as string | null) || null,
    name: (h.name as string | null) || null,
    quantity: Number(h.quantity || 0),
    institution_value: Number(h.institution_value || 0),
    institution_price: h.institution_price == null ? null : Number(h.institution_price),
    cost_basis: h.cost_basis == null ? null : Number(h.cost_basis),
    security_type: (h.security_type as string | null) || null,
    account_id: h.account_id as string,
  }));

  const by_bucket: Record<AllocationBucket, number> = {
    equity: 0,
    bonds: 0,
    cash: 0,
    other: 0,
  };
  let total = 0;
  for (const h of holdings) {
    const v = Math.max(0, h.institution_value);
    total += v;
    by_bucket[bucketFor(h.symbol, h.security_type)] += v;
  }

  const weights: Record<AllocationBucket, number> = {
    equity: total > 0 ? (by_bucket.equity / total) * 100 : 0,
    bonds: total > 0 ? (by_bucket.bonds / total) * 100 : 0,
    cash: total > 0 ? (by_bucket.cash / total) * 100 : 0,
    other: total > 0 ? (by_bucket.other / total) * 100 : 0,
  };

  return { holdings, total_value: round2(total), by_bucket, weights };
}

export async function loadOrDefaultPolicy(userId: string): Promise<PolicyWeights> {
  const supabase = getServiceSupabase();
  const { data } = await supabase
    .from('god_mode_policy')
    .select('label, equity_pct, bonds_pct, cash_pct, other_pct, notes')
    .eq('user_id', userId)
    .maybeSingle();

  if (data) {
    return {
      label: String(data.label || 'Lab policy'),
      equity_pct: Number(data.equity_pct ?? 60),
      bonds_pct: Number(data.bonds_pct ?? 30),
      cash_pct: Number(data.cash_pct ?? 5),
      other_pct: Number(data.other_pct ?? 5),
      notes: String(data.notes || ''),
    };
  }

  return {
    label: 'Lab 60/40',
    equity_pct: 60,
    bonds_pct: 30,
    cash_pct: 5,
    other_pct: 5,
    notes: 'Default educational target. Edit in GOD MODE.',
  };
}

export function allocationGaps(
  weights: Record<AllocationBucket, number>,
  policy: PolicyWeights
): { bucket: AllocationBucket; actual_pct: number; target_pct: number; gap_pct: number }[] {
  const targets: Record<AllocationBucket, number> = {
    equity: policy.equity_pct,
    bonds: policy.bonds_pct,
    cash: policy.cash_pct,
    other: policy.other_pct,
  };
  return (Object.keys(targets) as AllocationBucket[]).map((bucket) => ({
    bucket,
    actual_pct: round2(weights[bucket]),
    target_pct: round2(targets[bucket]),
    gap_pct: round2(weights[bucket] - targets[bucket]),
  }));
}

export async function enrichTopHoldingsWithQuotes(
  holdings: HoldingRow[],
  limit = 12
): Promise<{ holding: HoldingRow; quote: FinnhubQuote }[]> {
  const top = holdings.filter((h) => h.symbol).slice(0, limit);
  const quotes = await getFinnhubQuotes(top.map((h) => h.symbol as string));
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  return top.map((h) => ({
    holding: h,
    quote: bySym.get((h.symbol || '').toUpperCase()) || {
      symbol: h.symbol || '',
      price: 0,
      change: 0,
      percent_change: 0,
      high: 0,
      low: 0,
      open: 0,
      prev_close: 0,
      source: 'unavailable' as const,
    },
  }));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
