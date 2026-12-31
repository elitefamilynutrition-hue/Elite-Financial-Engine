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

function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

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
  employeeSource: string | null;
  matchSource: string | null;
  longTermDeposits: number | null;
  kReturnPct: number | null;
  kMarketChange: number | null;
  ltUnrealized: number | null;
  ltReturnPct: number | null;
  remaining401kRoom: number | null;
  combinedValue: number;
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

  if (input.combinedValue > 0) {
    parts.push(`The two mapped books total ${money(input.combinedValue)}.`);
  }

  if (input.ytdEmployee != null) {
    const matchBit =
      input.ytdMatch != null
        ? ` plus ${money(input.ytdMatch)} employer match`
        : '. Employer match is still unread; paystubs do not print it';
    parts.push(
      `401(k) contributions this year are ${money(input.ytdEmployee)} employee${matchBit}${
        input.kReturnPct != null ? `. Fidelity personal return is ${input.kReturnPct.toFixed(1)}%` : ''
      }${input.kMarketChange != null ? `, with ${money(input.kMarketChange)} of market-value change` : ''}.`
    );
  }

  if (input.longTermDeposits != null || input.ltReturnPct != null) {
    parts.push(
      `Fidelity long-term ${
        input.longTermDeposits != null ? `took in ${money(input.longTermDeposits)} of deposits` : 'has confirmed holdings'
      }${
        input.ltReturnPct != null
          ? ` and sits at ${input.ltReturnPct.toFixed(1)}% unrealized vs cost`
          : ''
      }${input.ltUnrealized != null ? ` (${money(input.ltUnrealized)})` : ''}.`
    );
  }

  const off = input.sleeves.filter((s) => s.mix_scored && s.gaps.some((g) => g.outside_band));
  if (off.length > 0) {
    parts.push(
      `${off.map((s) => s.label).join(' and ')} sit outside the written policy band. Review the mix; Investment Engine will not rebalance.`
    );
  }

  if (input.remaining401kRoom != null && input.remaining401kRoom > 0) {
    parts.push(`${money(input.remaining401kRoom)} of IRS employee 401(k) room remains. Match does not count against that cap.`);
  }

  if (parts.length === 0) {
    parts.push(input.healthReasons[0] || 'Map the two books and confirm holdings to open the advisor desk.');
  }

  return parts.slice(0, 6).join(' ');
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
  matchKnown: boolean;
  statementNeeded: boolean;
  kReturnPct: number | null;
  ltDeposits: number | null;
}): Recommendation[] {
  const recs: Recommendation[] = [];

  if (input.reviewCount > 0) {
    recs.push({
      lane: 'do',
      text: `Review ${input.reviewCount} new or unmapped account${input.reviewCount === 1 ? '' : 's'}. Assign 401(k), Fidelity long-term, or Ignore.`,
    });
  }

  if (input.statementNeeded) {
    recs.push({
      lane: 'do',
      text: 'Re-upload the 401(k) NetBenefits statement and the Fidelity brokerage statement so match, deposits, personal return, and cost basis can be scored.',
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
        text: `${sleeve.label} ${worst.bucket} is ${worst.actual_pct.toFixed(0)}% vs a ${worst.target_pct.toFixed(0)}% written policy. Either edit the policy to the mix you actually want, or review the funds. No trades are placed.`,
      });
    }
    if (sleeve.concentration.top_pct > 45 && sleeve.concentration.top_label) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} is concentrated in ${sleeve.concentration.top_label} (${sleeve.concentration.top_pct.toFixed(0)}%). Confirm that is the intended core holding, not drift.`,
      });
    }
    if (sleeve.cash_high) {
      recs.push({
        lane: 'watch',
        text: `${sleeve.label} cash is above the policy band. Confirm it is intentional runway, not idle cash.`,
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

  if (!input.matchKnown) {
    recs.push({
      lane: 'do',
      text: 'Employer match is missing. Paystubs will not show it. Confirm the 401(k) statement or enter Fidelity YTD match in Settings before judging taxable long-term risk.',
    });
  } else if (input.ytdEmployee != null && input.ytdEmployee > 0 && (input.ytdMatch || 0) <= 0) {
    recs.push({
      lane: 'watch',
      text: 'The 401(k) statement shows employee contributions and $0 employer match. Confirm the plan match formula on NetBenefits.',
    });
  } else if (input.ytdMatch != null && input.ytdMatch > 0) {
    recs.push({
      lane: 'leave',
      text: `Employer match of ${money(input.ytdMatch)} is on the 401(k) record. Keep deferrals high enough to collect the full match.`,
    });
  }

  if (input.ytdEmployee != null && input.remaining401kRoom != null && input.remaining401kRoom > 500) {
    recs.push({
      lane: 'do',
      text: `About ${money(input.remaining401kRoom)} of IRS 401(k) employee room remains this year. Fill match first, then decide how much of the leftover room to use.`,
    });
  }

  if (input.kReturnPct != null) {
    recs.push({
      lane: 'leave',
      text: `401(k) Fidelity personal return is ${input.kReturnPct.toFixed(1)}% for the statement period. Judge the mix and savings rate separately from that print.`,
    });
  }

  if (input.ltDeposits != null && input.ltDeposits === 0) {
    recs.push({
      lane: 'watch',
      text: 'The long-term statement shows $0 year-to-date deposits. Confirm whether taxable investing is paused on purpose.',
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
