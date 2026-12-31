import { describe, expect, it } from 'vitest';
import {
  mixGaps,
  mixWeights,
  roiFromCostBasis,
  scoreHealth,
  impliedGrowth,
} from '@/lib/lab/god-mode/engine';
import { buildRecommendations, buildSynopsis, defaultPolicy } from '@/lib/lab/god-mode/advisor';
import {
  accountNeedsInvestmentReview,
  guessGodModeRole,
  isLikelyCashOrDebtAccount,
} from '@/lib/lab/god-mode/account-roles';

describe('investment engine mix and ROI', () => {
  it('does not score mix when holdings are missing', () => {
    expect(mixWeights([])).toEqual({ equity: 0, bonds: 0, cash: 0, other: 0 });
  });

  it('flags mix outside the 5-point policy band', () => {
    const gaps = mixGaps(
      { equity: 95, bonds: 5, cash: 0, other: 0 },
      defaultPolicy('401k'),
      5
    );
    expect(gaps.find((g) => g.bucket === 'equity')?.outside_band).toBe(true);
  });

  it('withholds ROI when cost basis is missing', () => {
    const roi = roiFromCostBasis([
      { symbol: 'FXAIX', name: '500 Index', market_value: 10000, cost_basis: null },
    ]);
    expect(roi.available).toBe(false);
    expect(roi.roi_pct).toBeNull();
  });

  it('computes unrealized ROI only when every holding has cost basis', () => {
    const roi = roiFromCostBasis([
      { symbol: 'FXAIX', name: '500 Index', market_value: 12000, cost_basis: 10000 },
    ]);
    expect(roi.available).toBe(true);
    expect(roi.roi_pct).toBeCloseTo(20);
  });

  it('does not treat YTD contributions as lifetime growth', () => {
    const growth = impliedGrowth(120000, null);
    expect(growth.growth).toBeNull();
  });
});

describe('investment engine health and recs', () => {
  it('marks the desk needs_data when holdings are missing', () => {
    const health = scoreHealth({
      mapped401k: true,
      mappedLongTerm: true,
      missingHoldings: true,
      mismatch: false,
      stale: false,
      mixOffPolicy: false,
      concentrationHigh: false,
      matchCaptured: true,
    });
    expect(health.status).toBe('needs_data');
  });

  it('asks for a statement instead of inventing a mix', () => {
    const recs = buildRecommendations({
      reviewCount: 0,
      sleeves: [
        {
          role: '401k',
          label: '401(k)',
          mapped: true,
          holdings_ready: false,
          mix: null,
          mix_scored: false,
          gaps: [],
          concentration: { top_label: null, top_pct: 0 },
          roi: { available: false, roi_pct: null, reason: 'ROI unavailable: no holdings.' },
          contributions: { ytd: 8000, label: 'Paystub YTD' },
          growth: { growth: null, label: 'unavailable' },
          balance_mismatch: false,
          stale: false,
          cash_high: false,
        },
      ],
      overlap: [],
      ytdEmployee: 8000,
      ytdMatch: 3000,
      remaining401kRoom: 10000,
      matchKnown: true,
      statementNeeded: false,
      kReturnPct: null,
      ltDeposits: null,
    });
    expect(recs.some((r) => r.lane === 'do' && /statement/i.test(r.text))).toBe(true);
    expect(recs.some((r) => /invent/i.test(r.text))).toBe(false);
    expect(recs.some((r) => /employer match is \$0/i.test(r.text))).toBe(false);
  });

  it('writes a short synopsis when review is pending', () => {
    const text = buildSynopsis({
      health: 'needs_data',
      healthReasons: ['Map both books.'],
      sleeves: [],
      reviewCount: 2,
      ytdEmployee: null,
      ytdMatch: null,
      employeeSource: null,
      matchSource: null,
      longTermDeposits: null,
      kReturnPct: null,
      kMarketChange: null,
      ltUnrealized: null,
      ltReturnPct: null,
      remaining401kRoom: null,
      combinedValue: 0,
      compoundingOnPace: null,
    });
    expect(text).toMatch(/2 linked accounts/);
  });
});

describe('investment account review', () => {
  it('defaults checking to ignore rather than review', () => {
    expect(
      isLikelyCashOrDebtAccount({
        id: 'c',
        account_name: 'Chase Checking',
        account_type: 'depository',
        account_subtype: 'checking',
      })
    ).toBe(true);
    expect(
      accountNeedsInvestmentReview(
        {
          id: 'c',
          account_name: 'Chase Checking',
          account_type: 'depository',
          account_subtype: 'checking',
        },
        null
      )
    ).toBe(false);
  });

  it('does not guess a Fidelity checking account as long-term', () => {
    expect(
      guessGodModeRole({
        id: 'f',
        account_name: 'Fidelity Cash Management',
        account_type: 'depository',
        account_subtype: 'checking',
      })
    ).toBeNull();
  });
});
