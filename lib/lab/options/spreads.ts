import {
  OPTIONS_MAX_DTE,
  OPTIONS_MAX_WIDTH,
  OPTIONS_MIN_DTE,
  OPTIONS_MIN_WIDTH,
  frictionBucket,
} from '@/lib/lab/options/config';

export type OptionQuote = {
  expiration: string;
  strike: number;
  call_put: 'Call' | 'Put' | string;
  bid: number;
  ask: number;
  vol: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
};

export type SpreadCandidate = {
  structure: 'bull_call' | 'bear_put';
  expiry: string;
  dte: number;
  long_strike: number;
  short_strike: number;
  width: number;
  debit_mid: number;
  debit_natural: number;
  entry_friction: number;
  roundtrip_friction: number;
  friction_pct: number;
  friction_bucket: string;
  planned_risk: number;
  stress_risk: number;
  absolute_risk: number;
  max_profit: number;
  breakeven_move: number;
  atm_iv: number | null;
  net_delta: number | null;
  net_gamma: number | null;
  net_theta: number | null;
  net_vega: number | null;
  score: number;
  confidence: number;
  process_grade: 'A' | 'B' | 'C';
};

function mid(q: OptionQuote): number {
  return (q.bid + q.ask) / 2;
}

function validQuote(q: OptionQuote): boolean {
  return q.bid > 0 && q.ask > q.bid && Number.isFinite(q.bid) && Number.isFinite(q.ask);
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function inBand(delta: number | null, lo: number, hi: number): boolean {
  return delta != null && delta >= lo && delta <= hi;
}

export function atmSpotProxy(quotes: OptionQuote[]): { spot: number | null; method: string } {
  const calls = quotes.filter((q) => String(q.call_put).toLowerCase().startsWith('c') && validQuote(q));
  if (calls.length === 0) return { spot: null, method: 'unavailable' };
  const ranked = [...calls].sort(
    (a, b) => Math.abs((a.delta || 0) - 0.5) - Math.abs((b.delta || 0) - 0.5)
  );
  return { spot: ranked[0].strike, method: 'atm_strike_proxy' };
}

function riskNumbers(debit: number, roundtrip: number) {
  const absolute = debit;
  const planned = Math.min(absolute, Math.max(0.25 * debit, roundtrip + 10));
  const stress = Math.min(absolute, Math.max(planned * 1.6, debit * 0.5));
  return { planned, stress, absolute };
}

export function enumerateDebitSpreads(
  quotes: OptionQuote[],
  decisionDate: string
): SpreadCandidate[] {
  const byExpiry = new Map<string, OptionQuote[]>();
  for (const q of quotes) {
    if (!validQuote(q)) continue;
    const dte = daysBetween(decisionDate, q.expiration);
    if (dte < OPTIONS_MIN_DTE || dte > OPTIONS_MAX_DTE) continue;
    const list = byExpiry.get(q.expiration) || [];
    list.push(q);
    byExpiry.set(q.expiration, list);
  }

  const out: SpreadCandidate[] = [];
  const { spot } = atmSpotProxy(quotes);

  for (const [expiry, legs] of byExpiry) {
    const dte = daysBetween(decisionDate, expiry);
    const calls = legs
      .filter((q) => String(q.call_put).toLowerCase().startsWith('c'))
      .sort((a, b) => a.strike - b.strike);
    const puts = legs
      .filter((q) => String(q.call_put).toLowerCase().startsWith('p'))
      .sort((a, b) => a.strike - b.strike);

    for (let i = 0; i < calls.length; i += 1) {
      for (let j = i + 1; j < calls.length; j += 1) {
        const long = calls[i];
        const short = calls[j];
        const width = short.strike - long.strike;
        if (width < OPTIONS_MIN_WIDTH || width > OPTIONS_MAX_WIDTH) continue;
        if (!inBand(long.delta, 0.45, 0.7) || !inBand(short.delta, 0.2, 0.45)) continue;
        const candidate = buildCandidate('bull_call', long, short, width, dte, expiry, spot);
        if (candidate) out.push(candidate);
      }
    }

    for (let i = 0; i < puts.length; i += 1) {
      for (let j = i + 1; j < puts.length; j += 1) {
        const short = puts[i];
        const long = puts[j];
        const width = long.strike - short.strike;
        if (width < OPTIONS_MIN_WIDTH || width > OPTIONS_MAX_WIDTH) continue;
        if (!inBand(long.delta, -0.7, -0.45) || !inBand(short.delta, -0.45, -0.2)) continue;
        const candidate = buildCandidate('bear_put', long, short, width, dte, expiry, spot);
        if (candidate) out.push(candidate);
      }
    }
  }

  return out.sort((a, b) => b.score - a.score);
}

function buildCandidate(
  structure: 'bull_call' | 'bear_put',
  long: OptionQuote,
  short: OptionQuote,
  width: number,
  dte: number,
  expiry: string,
  spot: number | null
): SpreadCandidate | null {
  const debit_mid = mid(long) - mid(short);
  const debit_natural = long.ask - short.bid;
  if (!(debit_mid > 0) || !(debit_natural > 0) || debit_natural >= width * 100) return null;
  const debitMidDollars = debit_mid * 100;
  const debitNatDollars = debit_natural * 100;
  const entry_friction = debitNatDollars - debitMidDollars;
  const roundtrip_friction = Math.max(0, entry_friction * 2);
  const friction_pct = debitNatDollars > 0 ? roundtrip_friction / debitNatDollars : 1;
  const { planned, stress, absolute } = riskNumbers(debitNatDollars, roundtrip_friction);
  const max_profit = width * 100 - debitNatDollars;
  const breakeven_move =
    spot && spot > 0
      ? structure === 'bull_call'
        ? (long.strike + debit_natural - spot) / spot
        : (spot - (long.strike - debit_natural)) / spot
      : 0;
  const score = Math.max(0, 100 - friction_pct * 120 - Math.abs(debitNatDollars - 100) / 8);
  const confidence = Math.max(0.05, Math.min(0.55, 0.5 - friction_pct));
  const process_grade: 'A' | 'B' | 'C' =
    friction_pct <= 0.1 && debitNatDollars <= 150 ? 'B' : friction_pct <= 0.15 ? 'C' : 'C';

  return {
    structure,
    expiry,
    dte,
    long_strike: long.strike,
    short_strike: short.strike,
    width,
    debit_mid: round2(debitMidDollars),
    debit_natural: round2(debitNatDollars),
    entry_friction: round2(entry_friction),
    roundtrip_friction: round2(roundtrip_friction),
    friction_pct: round4(friction_pct),
    friction_bucket: frictionBucket(friction_pct),
    planned_risk: round2(planned),
    stress_risk: round2(stress),
    absolute_risk: round2(absolute),
    max_profit: round2(max_profit),
    breakeven_move: round4(breakeven_move),
    atm_iv: long.vol,
    net_delta: num(long.delta) - num(short.delta),
    net_gamma: num(long.gamma) - num(short.gamma),
    net_theta: num(long.theta) - num(short.theta),
    net_vega: num(long.vega) - num(short.vega),
    score: round2(score),
    confidence: round4(confidence),
    process_grade,
  };
}

function num(value: number | null): number {
  return value == null || !Number.isFinite(value) ? 0 : value;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
