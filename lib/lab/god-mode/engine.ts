import { computeFireProjection } from '@/lib/analytics/fire-projection';

export type MixBucket = 'equity' | 'bonds' | 'cash' | 'other';
export type HealthStatus = 'healthy' | 'watch' | 'needs_data' | 'off_policy';

export type MixWeights = Record<MixBucket, number>;

export type SleevePolicy = {
  role: '401k' | 'long_term';
  equity_pct: number;
  bonds_pct: number;
  cash_pct: number;
  other_pct: number;
  notes: string;
};

export type HoldingLike = {
  symbol: string | null;
  name: string | null;
  market_value: number;
  cost_basis?: number | null;
};

export const DEFAULT_POLICIES: Record<'401k' | 'long_term', SleevePolicy> = {
  '401k': {
    role: '401k',
    equity_pct: 80,
    bonds_pct: 15,
    cash_pct: 5,
    other_pct: 0,
    notes: 'Starting 401(k) policy. Edit to match the plan lineup and your horizon.',
  },
  long_term: {
    role: 'long_term',
    equity_pct: 70,
    bonds_pct: 25,
    cash_pct: 5,
    other_pct: 0,
    notes: 'Starting long-term policy. Edit after holdings are confirmed.',
  },
};

export function bucketForHolding(symbol: string | null, name: string | null): MixBucket {
  const blob = `${symbol || ''} ${name || ''}`.toLowerCase();
  if (/bnd|agg|tlt|ief|bond|fixed|fxnax|pimco|total rtn|tot bd|total return/.test(blob)) return 'bonds';
  if (/spaxx|fdrxx|cash|money market|stable|sweep/.test(blob)) return 'cash';
  if (symbol || name) return 'equity';
  return 'other';
}

export function mixWeights(holdings: HoldingLike[]): MixWeights {
  const by: MixWeights = { equity: 0, bonds: 0, cash: 0, other: 0 };
  let total = 0;
  for (const h of holdings) {
    const v = Math.max(0, Number(h.market_value) || 0);
    total += v;
    by[bucketForHolding(h.symbol, h.name)] += v;
  }
  return {
    equity: total > 0 ? (by.equity / total) * 100 : 0,
    bonds: total > 0 ? (by.bonds / total) * 100 : 0,
    cash: total > 0 ? (by.cash / total) * 100 : 0,
    other: total > 0 ? (by.other / total) * 100 : 0,
  };
}

export function mixGaps(
  actual: MixWeights,
  policy: SleevePolicy,
  band = 5
): {
  bucket: MixBucket;
  actual_pct: number;
  target_pct: number;
  gap_pct: number;
  outside_band: boolean;
}[] {
  const targets: MixWeights = {
    equity: policy.equity_pct,
    bonds: policy.bonds_pct,
    cash: policy.cash_pct,
    other: policy.other_pct,
  };
  return (Object.keys(targets) as MixBucket[]).map((bucket) => {
    const gap = actual[bucket] - targets[bucket];
    return {
      bucket,
      actual_pct: round1(actual[bucket]),
      target_pct: round1(targets[bucket]),
      gap_pct: round1(gap),
      outside_band: Math.abs(gap) > band,
    };
  });
}

export function concentration(holdings: HoldingLike[]): {
  top_label: string | null;
  top_pct: number;
} {
  const total = holdings.reduce((s, h) => s + Math.max(0, h.market_value), 0);
  const top = [...holdings].sort((a, b) => b.market_value - a.market_value)[0];
  if (!top || total <= 0) return { top_label: null, top_pct: 0 };
  return {
    top_label: top.symbol || top.name,
    top_pct: (top.market_value / total) * 100,
  };
}

export function impliedGrowth(currentValue: number, contributions: number | null): {
  contributions: number | null;
  growth: number | null;
  label: string;
} {
  if (contributions == null || !(currentValue > 0)) {
    return {
      contributions,
      growth: null,
      label: 'Growth unavailable until contribution history is complete.',
    };
  }
  return {
    contributions,
    growth: currentValue - contributions,
    label: 'Estimate: current value minus known contributions. Not a tax-lot return.',
  };
}

export function roiFromStatementReturn(input: {
  personalReturnPct: number | null;
  costBasis: number | null;
  marketValue: number;
  unrealizedGain: number | null;
  kind: '401k' | 'long_term';
}): {
  available: boolean;
  cost_basis: number | null;
  market_value: number;
  roi_pct: number | null;
  reason: string;
} | null {
  if (input.kind === '401k' && input.personalReturnPct != null) {
    return {
      available: true,
      cost_basis: input.costBasis,
      market_value: input.marketValue,
      roi_pct: input.personalReturnPct,
      reason: 'Fidelity personal rate of return for the statement period. Time-weighted, not cost-basis ROI.',
    };
  }
  if (input.costBasis != null && input.costBasis > 0 && input.marketValue > 0) {
    const gain = input.unrealizedGain ?? input.marketValue - input.costBasis;
    return {
      available: true,
      cost_basis: input.costBasis,
      market_value: input.marketValue,
      roi_pct: (gain / input.costBasis) * 100,
      reason: 'Unrealized gain vs statement cost basis. Not a time-weighted or vs-market return.',
    };
  }
  return null;
}

export function roiFromCostBasis(holdings: HoldingLike[]): {
  available: boolean;
  cost_basis: number | null;
  market_value: number;
  roi_pct: number | null;
  reason: string;
} {
  const market = holdings.reduce((s, h) => s + Math.max(0, h.market_value), 0);
  const withBasis = holdings.filter((h) => h.cost_basis != null && Number(h.cost_basis) > 0);
  if (holdings.length === 0) {
    return {
      available: false,
      cost_basis: null,
      market_value: 0,
      roi_pct: null,
      reason: 'ROI unavailable: no holdings.',
    };
  }
  if (withBasis.length !== holdings.length) {
    return {
      available: false,
      cost_basis: null,
      market_value: market,
      roi_pct: null,
      reason: 'Return unavailable until the confirmed statement includes Fidelity personal return or cost basis. Re-upload the statement.',
    };
  }
  const cost = withBasis.reduce((s, h) => s + Number(h.cost_basis || 0), 0);
  if (!(cost > 0)) {
    return {
      available: false,
      cost_basis: cost,
      market_value: market,
      roi_pct: null,
      reason: 'ROI unavailable: cost basis is zero.',
    };
  }
  return {
    available: true,
    cost_basis: cost,
    market_value: market,
    roi_pct: ((market - cost) / cost) * 100,
    reason: 'Unrealized gain vs cost basis. Not a time-weighted or vs-market return.',
  };
}

export function scoreHealth(input: {
  mapped401k: boolean;
  mappedLongTerm: boolean;
  missingHoldings: boolean;
  mismatch: boolean;
  stale: boolean;
  mixOffPolicy: boolean;
  concentrationHigh: boolean;
  matchCaptured: boolean | null;
}): { status: HealthStatus; reasons: string[] } {
  const reasons: string[] = [];
  if (!input.mapped401k || !input.mappedLongTerm) reasons.push('Map both the 401(k) and long-term accounts.');
  if (input.missingHoldings) reasons.push('One or both books are missing fund holdings.');
  if (input.mismatch) reasons.push('Holdings do not add up to the linked balance.');
  if (input.stale) reasons.push('Holdings or statement date looks stale.');
  if (reasons.length > 0) return { status: 'needs_data', reasons };

  if (input.mixOffPolicy) reasons.push('Mix is outside the written policy band.');
  if (input.concentrationHigh) reasons.push('One fund dominates a book.');
  if (input.matchCaptured === false) reasons.push('Employer match may not be fully captured.');
  if (input.mixOffPolicy) return { status: 'off_policy', reasons };
  if (reasons.length > 0) return { status: 'watch', reasons };
  return { status: 'healthy', reasons: ['Books are mapped, holdings are present, and mix is inside the policy band.'] };
}

export function compoundingSnapshot(input: {
  investedCapital: number;
  annualContribution: number;
  currentAge: number;
  targetRetirementAge: number;
  monthlyBurn: number;
  swrPct: number;
  inflationPct: number;
  nominalReturnPct: number;
}) {
  const fire = computeFireProjection({
    currentNetWorth: input.investedCapital,
    investedCapital: input.investedCapital,
    monthlyBurn: input.monthlyBurn,
    safeWithdrawalRatePct: input.swrPct,
    inflationPct: input.inflationPct,
    nominalReturnPct: input.nominalReturnPct,
    currentAge: input.currentAge,
    targetRetirementAge: input.targetRetirementAge,
    annualContribution: input.annualContribution,
  });

  const r = fire.effectiveReturnPct / 100;
  let crossoverAge: number | null = null;
  let value = Math.max(0, input.investedCapital);
  for (let i = 0; i < fire.yearsToTarget; i += 1) {
    const growth = value * r;
    if (crossoverAge == null && growth > input.annualContribution && input.annualContribution > 0) {
      crossoverAge = input.currentAge + i;
    }
    value = value * (1 + r) + input.annualContribution;
  }

  const twelveMonth =
    input.investedCapital * (1 + r) + input.annualContribution;

  return {
    fire_target: fire.fireTarget,
    progress_pct: fire.progressPct,
    terminal_projected: fire.terminalProjected,
    is_on_pace: fire.isOnPace,
    pace_reason: fire.paceReason,
    assumed_return_pct: fire.effectiveReturnPct,
    years_to_retirement: fire.yearsToTarget,
    compounding_crossover_age: crossoverAge,
    projected_12_month_value: Math.round(twelveMonth),
    series: fire.series.filter((_, idx) => idx % 5 === 0 || idx === fire.series.length - 1),
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
