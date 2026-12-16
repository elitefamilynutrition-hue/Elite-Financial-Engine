/**
 * Teachable investor lenses for Lab GOD MODE (curriculum, not advice).
 */

export type GodModeLensId =
  | 'balanced'
  | 'buffett_quality'
  | 'graham_value'
  | 'lynch_growth'
  | 'dalio_risk'
  | 'trend_momentum'
  | 'options_defined_risk';

export type GodModeLens = {
  id: GodModeLensId;
  label: string;
  summary: string;
  checklist: string[];
  options_note: string;
};

export const GOD_MODE_LENSES: readonly GodModeLens[] = [
  {
    id: 'balanced',
    label: 'Balanced operator',
    summary: 'Blend quality, diversification, and regime awareness. Prefer clarity over narrative.',
    checklist: [
      'What must be true for this thesis?',
      'Where is concentration risk in the book?',
      'What falsifies the view in 30 days?',
    ],
    options_note: 'Prefer defined-risk structures if expressing a short-dated view.',
  },
  {
    id: 'buffett_quality',
    label: 'Buffett / quality',
    summary: 'Durable moat, owner earnings, margin of safety, long holding period.',
    checklist: [
      'Is the business understandable with predictable cash?',
      'Does price offer a margin of safety vs intrinsic?',
      'Would you own it for 10 years with no quote?',
    ],
    options_note: 'Long-dated calls only if you already want the equity; avoid lottery tickets.',
  },
  {
    id: 'graham_value',
    label: 'Graham / value',
    summary: 'Asset/earnings support, skepticism of stories, demand a discount.',
    checklist: [
      'What is the hard floor (assets / normalized earnings)?',
      'Is the market pricing permanent impairment?',
      'What is the catalyst to close the gap?',
    ],
    options_note: 'Selling rich premium only with defined risk; never naked short convexity.',
  },
  {
    id: 'lynch_growth',
    label: 'Lynch / growth',
    summary: 'Growth you can understand, PEG discipline, “buy what you know” with homework.',
    checklist: [
      'Is growth still accelerating vs expectations?',
      'Is valuation paying for perfection?',
      'What second-derivative metric to watch next?',
    ],
    options_note: 'Debit call spreads can express upside with capped loss when IV is elevated.',
  },
  {
    id: 'dalio_risk',
    label: 'Dalio-style risk balance',
    summary: 'Diversify across economic climates; watch correlated pain, not just names.',
    checklist: [
      'How does this book behave in inflation / growth shock?',
      'Are equity and credit risk double-counted?',
      'What ballast is actually uncorrelated?',
    ],
    options_note: 'Hedges (put spreads) are tuition for survival, not alpha toys.',
  },
  {
    id: 'trend_momentum',
    label: 'Trend / momentum',
    summary: 'Respect price. Ride strength, cut weakness, avoid averaging down on broken trends.',
    checklist: [
      'Is price above a meaningful moving regime?',
      'Where is the invalidation level?',
      'Is volume confirming the move?',
    ],
    options_note: 'Trend followers often use calls/call spreads on strength; stop via structure expiry/invalidation.',
  },
  {
    id: 'options_defined_risk',
    label: 'Options classroom',
    summary: 'Teach structures: long call/put, verticals, iron condor intuition — Finnhub quotes only (no chain vendor).',
    checklist: [
      'What is the directional hypothesis and time box?',
      'Max loss if wrong on day one?',
      'Is IV likely to expand or crush into the event?',
    ],
    options_note:
      'Without a paid options API we teach structure families and Greeks conceptually; pick strikes in your broker after homework.',
  },
] as const;

export function getLens(id: string | null | undefined): GodModeLens {
  return GOD_MODE_LENSES.find((l) => l.id === id) || GOD_MODE_LENSES[0];
}

/** Static options curriculum blocks (no chain data required). */
export const OPTIONS_CURRICULUM = [
  {
    id: 'greeks_101',
    title: 'Greeks in one screen',
    body: 'Delta ≈ directional exposure; Theta ≈ time decay; Vega ≈ sensitivity to implied vol; Gamma ≈ how fast delta changes. Defined-risk spreads cap Gamma nightmares.',
  },
  {
    id: 'verticals',
    title: 'Vertical spreads',
    body: 'Bull call debit spread: upside view, capped loss = net debit. Bear put debit spread: downside view. Credit spreads: collect premium when you think the market stays away from a short strike — still defined risk if you buy the wing.',
  },
  {
    id: 'iv_crush',
    title: 'IV crush after events',
    body: 'Before earnings, IV is often elevated. Long options can lose even if direction is right if IV collapses. Spreads reduce vega vs naked longs.',
  },
  {
    id: 'never_naked',
    title: 'Lab rule: no naked short options',
    body: 'For teaching and any “candidate” language: defined-risk only. Unlimited-loss short calls/puts are out of Lab scope.',
  },
] as const;
