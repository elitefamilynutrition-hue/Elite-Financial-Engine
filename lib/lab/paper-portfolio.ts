import { getServiceSupabase } from '@/lib/supabase-admin';
import { getPaperPrice, normalizeSymbol } from '@/lib/lab/paper-prices';
import {
  PAPER_MAX_POSITIONS,
  PAPER_STARTING_CASH,
  PAPER_STOP_EQUITY,
  assertPaperLegs,
  type ProposalLeg,
} from '@/lib/lab/paper-rules';

export type PaperSnapshot = {
  portfolio: {
    id: string;
    name: string;
    cash: number;
    starting_cash: number;
    status: string;
    stop_reason: string | null;
  };
  positions: {
    symbol: string;
    asset_class: string;
    quantity: number;
    avg_cost: number;
    mark: number;
    mark_source: string;
    market_value: number;
  }[];
  equity: number;
  pending_proposals: unknown[];
  recent_orders: unknown[];
  recent_digests: unknown[];
};

export async function getOrCreateActivePortfolio(userId: string) {
  const supabase = getServiceSupabase();
  const { data: existing } = await supabase
    .from('lab_paper_portfolios')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle();

  if (existing) return existing;

  const { data: created, error } = await supabase
    .from('lab_paper_portfolios')
    .insert({
      user_id: userId,
      name: 'Playground $100',
      starting_cash: PAPER_STARTING_CASH,
      cash: PAPER_STARTING_CASH,
      status: 'active',
    })
    .select('*')
    .single();

  if (error) throw error;
  return created;
}

export async function resetPaperPortfolio(userId: string) {
  const supabase = getServiceSupabase();
  await supabase
    .from('lab_paper_portfolios')
    .update({ status: 'stopped', stop_reason: 'reset', updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'active');

  return getOrCreateActivePortfolio(userId);
}

export async function loadPaperSnapshot(userId: string): Promise<PaperSnapshot> {
  const supabase = getServiceSupabase();
  const portfolio = await getOrCreateActivePortfolio(userId);

  const { data: positions } = await supabase
    .from('lab_paper_positions')
    .select('*')
    .eq('portfolio_id', portfolio.id)
    .gt('quantity', 0);

  const marked = [];
  let positionsValue = 0;
  for (const p of positions || []) {
    const { price, source } = await getPaperPrice(p.symbol);
    const qty = Number(p.quantity);
    const mv = qty * price;
    positionsValue += mv;
    marked.push({
      symbol: p.symbol,
      asset_class: p.asset_class,
      quantity: qty,
      avg_cost: Number(p.avg_cost),
      mark: price,
      mark_source: source,
      market_value: round2(mv),
    });
  }

  const cash = Number(portfolio.cash);
  const equity = round2(cash + positionsValue);

  if (portfolio.status === 'active' && equity < PAPER_STOP_EQUITY) {
    await supabase
      .from('lab_paper_portfolios')
      .update({
        status: 'stopped',
        stop_reason: 'equity_below_stop',
        updated_at: new Date().toISOString(),
      })
      .eq('id', portfolio.id);
    portfolio.status = 'stopped';
    portfolio.stop_reason = 'equity_below_stop';
  }

  const { data: pending } = await supabase
    .from('lab_paper_proposals')
    .select('*')
    .eq('portfolio_id', portfolio.id)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(10);

  const { data: orders } = await supabase
    .from('lab_paper_orders')
    .select('*')
    .eq('portfolio_id', portfolio.id)
    .order('filled_at', { ascending: false })
    .limit(20);

  const { data: digests } = await supabase
    .from('lab_paper_digests')
    .select('*')
    .eq('portfolio_id', portfolio.id)
    .order('created_at', { ascending: false })
    .limit(5);

  return {
    portfolio: {
      id: portfolio.id,
      name: portfolio.name,
      cash,
      starting_cash: Number(portfolio.starting_cash),
      status: portfolio.status,
      stop_reason: portfolio.stop_reason,
    },
    positions: marked,
    equity,
    pending_proposals: pending || [],
    recent_orders: orders || [],
    recent_digests: digests || [],
  };
}

export async function createProposal(
  userId: string,
  input: { thesis: string; risk_notes?: string; legs: ProposalLeg[]; signals?: unknown[] }
) {
  const snap = await loadPaperSnapshot(userId);
  if (snap.portfolio.status !== 'active') {
    throw new Error('Playground is stopped. Reset to continue.');
  }

  assertPaperLegs(input.legs, {
    cash: snap.portfolio.cash,
    equity: snap.equity,
    positionCount: snap.positions.length,
    symbols: new Set(snap.positions.map((p) => p.symbol)),
  });

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from('lab_paper_proposals')
    .insert({
      portfolio_id: snap.portfolio.id,
      user_id: userId,
      status: 'pending',
      thesis: input.thesis || '',
      risk_notes: input.risk_notes || '',
      legs: input.legs,
      signals: input.signals || [],
    })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function resolveProposal(
  userId: string,
  proposalId: string,
  action: 'approve' | 'reject'
) {
  const supabase = getServiceSupabase();
  const { data: proposal, error } = await supabase
    .from('lab_paper_proposals')
    .select('*')
    .eq('id', proposalId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  if (!proposal) throw new Error('Proposal not found.');
  if (proposal.status !== 'pending') throw new Error('Proposal already resolved.');

  if (action === 'reject') {
    const { data, error: updErr } = await supabase
      .from('lab_paper_proposals')
      .update({ status: 'rejected', resolved_at: new Date().toISOString() })
      .eq('id', proposalId)
      .select('*')
      .single();
    if (updErr) throw updErr;
    return { proposal: data, orders: [] as unknown[] };
  }

  const snap = await loadPaperSnapshot(userId);
  if (snap.portfolio.status !== 'active') throw new Error('Playground is stopped.');

  const legs = (proposal.legs || []) as ProposalLeg[];
  assertPaperLegs(legs, {
    cash: snap.portfolio.cash,
    equity: snap.equity,
    positionCount: snap.positions.length,
    symbols: new Set(snap.positions.map((p) => p.symbol)),
  });

  let cash = snap.portfolio.cash;
  const posMap = new Map(snap.positions.map((p) => [p.symbol, { ...p }]));
  const orders: unknown[] = [];

  for (const leg of legs) {
    const symbol = normalizeSymbol(leg.symbol);
    const { price } = await getPaperPrice(symbol);

    if (leg.side === 'buy') {
      const notional = Number(leg.notional_usd);
      const qty = notional / price;
      if (qty <= 0) throw new Error(`Zero qty for ${symbol}`);
      cash -= notional;
      const prev = posMap.get(symbol);
      if (prev) {
        const newQty = prev.quantity + qty;
        const newCost = (prev.avg_cost * prev.quantity + price * qty) / newQty;
        posMap.set(symbol, {
          ...prev,
          quantity: newQty,
          avg_cost: newCost,
          market_value: newQty * price,
          mark: price,
        });
      } else {
        if (posMap.size >= PAPER_MAX_POSITIONS) {
          throw new Error('Max positions reached.');
        }
        posMap.set(symbol, {
          symbol,
          asset_class: leg.asset_class || 'etf',
          quantity: qty,
          avg_cost: price,
          mark: price,
          mark_source: 'fill',
          market_value: notional,
        });
      }
      const { data: order, error: oErr } = await supabase
        .from('lab_paper_orders')
        .insert({
          portfolio_id: snap.portfolio.id,
          proposal_id: proposalId,
          user_id: userId,
          symbol,
          side: 'buy',
          quantity: qty,
          fill_price: price,
        })
        .select('*')
        .single();
      if (oErr) throw oErr;
      orders.push(order);
    } else {
      const prev = posMap.get(symbol);
      if (!prev || prev.quantity <= 0) throw new Error(`No position to sell: ${symbol}`);
      const qty =
        leg.quantity === 'all' || leg.quantity == null ? prev.quantity : Number(leg.quantity);
      if (!(qty > 0) || qty > prev.quantity + 1e-9) throw new Error(`Bad sell qty for ${symbol}`);
      cash += qty * price;
      const remaining = prev.quantity - qty;
      if (remaining <= 1e-8) posMap.delete(symbol);
      else posMap.set(symbol, { ...prev, quantity: remaining, market_value: remaining * price });

      const { data: order, error: oErr } = await supabase
        .from('lab_paper_orders')
        .insert({
          portfolio_id: snap.portfolio.id,
          proposal_id: proposalId,
          user_id: userId,
          symbol,
          side: 'sell',
          quantity: qty,
          fill_price: price,
        })
        .select('*')
        .single();
      if (oErr) throw oErr;
      orders.push(order);
    }
  }

  if (cash < -0.01) throw new Error('Cash would go negative.');

  await supabase
    .from('lab_paper_portfolios')
    .update({ cash: round2(cash), updated_at: new Date().toISOString() })
    .eq('id', snap.portfolio.id);

  // Upsert positions
  await supabase.from('lab_paper_positions').delete().eq('portfolio_id', snap.portfolio.id);
  const rows = [...posMap.values()].map((p) => ({
    portfolio_id: snap.portfolio.id,
    user_id: userId,
    symbol: p.symbol,
    asset_class: p.asset_class,
    quantity: p.quantity,
    avg_cost: p.avg_cost,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error: pErr } = await supabase.from('lab_paper_positions').insert(rows);
    if (pErr) throw pErr;
  }

  const { data: updatedProp, error: propErr } = await supabase
    .from('lab_paper_proposals')
    .update({ status: 'approved', resolved_at: new Date().toISOString() })
    .eq('id', proposalId)
    .select('*')
    .single();
  if (propErr) throw propErr;

  return { proposal: updatedProp, orders };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
