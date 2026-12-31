import type { HealthStatus, MixWeights, SleevePolicy } from '@/lib/lab/god-mode/engine';
import { mixGaps } from '@/lib/lab/god-mode/engine';

export type RecLane = 'do' | 'watch' | 'leave';

export type Recommendation = {
  lane: RecLane;
  text: string;
};

export type SleeveAdvisor = {
  role: '401k' | 'long_term';
  label: string;
  mapped: boolean;
  holdings_ready: boolean;
  mix: MixWeights | null;
  mix_scored: boolean;
  gaps: ReturnType<typeof mixGaps>;
  concentration: { top_label: string | null; top_pct: number };
  roi: {
    available: boolean;
    roi_pct: number | null;
    reason: string;
  };
  contributions: {
    ytd: number | null;
    label: string;
  };
  growth: {
    growth: number | null;
    label: string;
  };
};

export function sleeveLabel(role: '401k' | 'long_term'): string {
  return role === '401k' ? '401(k)' : 'Fidelity long-term';
}

export function buildSynopsis(input: {
  health: HealthStatus;
  healthReasons: string[];
  sleeves: SleeveAdvisor[];
  reviewCount: number;
  ytdEmployee: number | null;
  ytdMatch: number | null;
  compoundingOnPace: boolean | null;
}): string {
  const parts: string[] = [];
  if (input.reviewCount > 0) {
    parts.push(
      `${input.reviewCount} linked account${input.reviewCount === 1 ? '' : 's'} still need a 401(k), long-term, or ignore decision.`
    );
  }

  const missing = input.sleeves.filter((s) => s.mapped && !s.holdings_ready);
  if (missing.length > 0) {
    parts.push(
      `${missing.map((s) => s.label).join(' and ')} ${missing.length === 1 ? 'has' : 'have'} a balance and no confirmed funds. Upload a statement before mix is scored.`
    );
  }

  const off = input.sleeves.filter((s) => s.mix_scored && s.gaps.some((g) => g.outside_band));
  if (off.length > 0) {
    parts.push(
      `${off.map((s) => s.label).join(' and ')} sit outside the written policy band. Review the mix; Investment Engine will not rebalance.`
    );
  }

  if (input.ytdEmployee != null) {
    parts.push(
      `Paystub YTD employee 401(k) deferrals are $${Math.round(input.ytdEmployee).toLocaleString('en-US')}${
        input.ytdMatch != null
          ? `, with $${Math.round(input.ytdMatch).toLocaleString('en-US')} employer match`
          : ''
      }.`
    );
  }

  if (input.compoundingOnPace === true) {
    parts.push('At the profile return assumption, the two books are on a FIRE-pace path.');
  } else if (input.compoundingOnPace === false) {
    parts.push('At the profile return assumption, the two books are short of the FIRE target without more savings or time.');
  }

  if (parts.length === 0) {
    parts.push(input.healthReasons[0] || 'Map the two books and confirm holdings to open the advisor desk.');
  }

  return parts.slice(0, 4).join(' ');
}

export function buildRecommendations(input: {
  reviewCount: number;
  sleeves: Array<
    SleeveAdvisor & {
      balance_mismatch: boolean;
      stale: boolean;
      cash_high: boolean;
    }
  >;
  overlap: string[];
  ytdEmployee: number | null;
  ytdMatch: number | null;
  remaining401kRoom: number | null;
  matchWatch: boolean;
}): Recommendation[] {
  const recs: Recommendation[] = [];

  if (input.reviewCount > 0) {
    recs.push({
      lane: 'do',
      text: `Review ${input.reviewCount} new or unmapped account${input.reviewCount === 1 ? '' : 's'}. Assign 401(k), Fidelity long-term, or Ignore.`,
    });
  }

  for (const sleeve of input.sleeves) {
    if (!sleeve.mapped) {
      recs.push({
        lane: 'do',
        text: `Map a linked account to ${sleeve.label}. Investment Engine will not invent this book.`,
      });
      continue;
    }
    if (!sleeve.holdings_ready) {
      recs.push({
        lane: 'do',
        text: `Upload the latest ${sleeve.label} statement, or connect Plaid Investments. Mix stays unscored until funds are confirmed.`,
      });
      continue;
    }
    if (sleeve.balance_mismatch) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} holdings do not add up to the linked balance. Treat the book as incomplete until the statement or sync matches.`,
      });
    }
    if (sleeve.stale) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} holdings look stale. Refresh Plaid Investments or upload a newer statement.`,
      });
    }
    if (sleeve.mix_scored && sleeve.gaps.some((g) => g.outside_band)) {
      const worst = [...sleeve.gaps].sort((a, b) => Math.abs(b.gap_pct) - Math.abs(a.gap_pct))[0];
      recs.push({
        lane: 'do',
        text: `${sleeve.label} ${worst.bucket} is ${worst.actual_pct.toFixed(0)}% vs a ${worst.target_pct.toFixed(0)}% policy. Review the written mix; no trades are placed.`,
      });
    }
    if (sleeve.concentration.top_pct > 45 && sleeve.concentration.top_label) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} is concentrated in ${sleeve.concentration.top_label} (${sleeve.concentration.top_pct.toFixed(0)}%). Confirm that matches the policy for this account.`,
      });
    }
    if (sleeve.cash_high) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} cash is above the policy band. Confirm it is intentional runway, not idle cash.`,
      });
    }
    if (!sleeve.roi.available && sleeve.holdings_ready) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label}: ${sleeve.roi.reason}`,
      });
    }
    if (
      sleeve.mapped &&
      sleeve.holdings_ready &&
      sleeve.mix_scored &&
      !sleeve.gaps.some((g) => g.outside_band) &&
      sleeve.concentration.top_pct <= 45
    ) {
      recs.push({
        lane: 'leave',
        text: `${sleeve.label} mix is inside the policy band. Leave it unless the written policy changes.`,
      });
    }
  }

  if (input.matchWatch) {
    recs.push({
      lane: 'watch',
      text: 'Employee 401(k) deferrals are on the latest stub and employer match is $0. Confirm the match formula before adding taxable long-term risk.',
    });
  } else if (input.ytdEmployee != null && input.remaining401kRoom != null && input.remaining401kRoom > 500) {
    recs.push({
      lane: 'do',
      text: `About $${Math.round(input.remaining401kRoom).toLocaleString('en-US')} of IRS 401(k) employee room remains this year. Capture match first.`,
    });
  } else if (input.ytdEmployee != null) {
    recs.push({
      lane: 'leave',
      text: '401(k) deferrals are on file. Keep the current paycheck path unless the match or IRS room changes.',
    });
  }

  if (input.overlap.length > 0) {
    recs.push({
      lane: 'watch',
      text: `Overlap: ${input.overlap.slice(0, 4).join(', ')} appear in both books. Check combined exposure before adding more.`,
    });
  }

  recs.push({
    lane: 'leave',
    text: 'Investment Engine is advisory only. It does not place trades, move 401(k) money, pick stocks, or run the options Playground.',
  });

  return recs;
}

export function defaultPolicy(role: '401k' | 'long_term', stored?: Partial<SleevePolicy> | null): SleevePolicy {
  const base: SleevePolicy =
    role === '401k'
      ? {
          role: '401k',
          equity_pct: 80,
          bonds_pct: 15,
          cash_pct: 5,
          other_pct: 0,
          notes: 'Starting 401(k) policy. Edit to match the plan lineup and your horizon.',
        }
      : {
          role: 'long_term',
          equity_pct: 70,
          bonds_pct: 25,
          cash_pct: 5,
          other_pct: 0,
          notes: 'Starting long-term policy. Edit after holdings are confirmed.',
        };
  if (!stored) return base;
  return {
    role,
    equity_pct: Number(stored.equity_pct ?? base.equity_pct),
    bonds_pct: Number(stored.bonds_pct ?? base.bonds_pct),
    cash_pct: Number(stored.cash_pct ?? base.cash_pct),
    other_pct: Number(stored.other_pct ?? base.other_pct),
    notes: String(stored.notes ?? base.notes),
  };
}
