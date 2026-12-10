/** Hard rules for Lab paper playground v1 — stocks/ETFs only, no options. */

export const PAPER_STARTING_CASH = 100;
export const PAPER_MAX_POSITIONS = 4;
export const PAPER_MAX_WEIGHT = 0.4; // 40% of equity per name at proposal time
export const PAPER_STOP_EQUITY = 1; // stop playground below $1 mark
export const PAPER_ALLOWED_ASSET = new Set(['etf', 'stock']);

export type ProposalLeg = {
  symbol: string;
  side: 'buy' | 'sell';
  /** Dollar notional for buys; quantity for sells (or 'all'). */
  notional_usd?: number;
  quantity?: number | 'all';
  asset_class?: 'etf' | 'stock';
};

export function assertPaperLegs(
  legs: ProposalLeg[],
  ctx: { cash: number; equity: number; positionCount: number; symbols: Set<string> }
): void {
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new Error('Proposal needs at least one leg.');
  }
  if (legs.length > PAPER_MAX_POSITIONS) {
    throw new Error(`Max ${PAPER_MAX_POSITIONS} legs per proposal.`);
  }

  let buyNotional = 0;
  const newSymbols = new Set(ctx.symbols);

  for (const leg of legs) {
    const sym = (leg.symbol || '').toUpperCase();
    if (!sym || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) {
      throw new Error(`Invalid symbol: ${leg.symbol}`);
    }
    const ac = leg.asset_class || 'etf';
    if (!PAPER_ALLOWED_ASSET.has(ac)) {
      throw new Error('Options and other derivatives are disabled in playground v1.');
    }
    if (leg.side === 'buy') {
      const n = Number(leg.notional_usd || 0);
      if (!(n > 0)) throw new Error(`Buy leg ${sym} needs notional_usd > 0.`);
      if (n / Math.max(ctx.equity, 1) > PAPER_MAX_WEIGHT + 1e-6) {
        throw new Error(`Buy ${sym} exceeds ${PAPER_MAX_WEIGHT * 100}% of equity.`);
      }
      buyNotional += n;
      newSymbols.add(sym);
    }
  }

  if (buyNotional > ctx.cash + 1e-6) {
    throw new Error('Insufficient paper cash for proposed buys.');
  }
  if (newSymbols.size > PAPER_MAX_POSITIONS) {
    throw new Error(`Portfolio would exceed ${PAPER_MAX_POSITIONS} positions.`);
  }
}
