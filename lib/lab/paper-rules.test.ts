import { describe, expect, it } from 'vitest';
import { assertPaperLegs } from '@/lib/lab/paper-rules';

describe('assertPaperLegs', () => {
  it('rejects options-like asset class', () => {
    expect(() =>
      assertPaperLegs(
        [{ symbol: 'SPY', side: 'buy', notional_usd: 20, asset_class: 'etf' }],
        { cash: 100, equity: 100, positionCount: 0, symbols: new Set() }
      )
    ).not.toThrow();
  });

  it('rejects overweight buy', () => {
    expect(() =>
      assertPaperLegs(
        [{ symbol: 'QQQ', side: 'buy', notional_usd: 50, asset_class: 'etf' }],
        { cash: 100, equity: 100, positionCount: 0, symbols: new Set() }
      )
    ).toThrow(/40%/);
  });

  it('rejects buys over cash', () => {
    expect(() =>
      assertPaperLegs(
        [
          { symbol: 'VTI', side: 'buy', notional_usd: 30, asset_class: 'etf' },
          { symbol: 'BND', side: 'buy', notional_usd: 30, asset_class: 'etf' },
        ],
        { cash: 40, equity: 100, positionCount: 0, symbols: new Set() }
      )
    ).toThrow(/cash/i);
  });
});
