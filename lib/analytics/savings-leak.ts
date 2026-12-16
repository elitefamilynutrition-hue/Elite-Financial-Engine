/**
 * Savings ratio + subscription / leak detection.
 * Deterministic heuristics only — scalable across tenants (no per-user ML).
 *
 * Leak scan prefers known subscription merchants + tight monthly/annual cadence.
 * Dining, merchandise, and one-off/reimbursed/business rows are excluded.
 */

import { effectiveCategory, isExcludedFromBurn, resolveIntent } from '@/lib/analytics/intent';
import { merchantNetKey, normalizeMerchantKey } from '@/lib/analytics/merchants';
import { pfcPrimaryFromCategory } from '@/lib/analytics/category-buckets';

export interface LeakTx {
  id?: string;
  amount: number | string | null;
  date: string;
  name?: string | null;
  merchant_name?: string | null;
  category?: string | null;
  user_category_override?: string | null;
  transaction_intent?: string | null;
  is_internal_transfer?: boolean | null;
  user_intent_override?: string | null;
  exclude_from_burn?: boolean | null;
  override_reason?: string | null;
  pending?: boolean | null;
}

export interface SavingsRatioResult {
  window_days: number;
  net_inflow: number;
  operational_outflow: number;
  monthly_savings: number;
  monthly_savings_rate_pct: number | null;
  annualized_savings: number;
}

export interface SubscriptionLeak {
  merchant_key: string;
  display_name: string;
  occurrences: number;
  avg_amount: number;
  last_amount: number;
  last_date: string;
  estimated_monthly: number;
  estimated_annual: number;
  cadence: 'monthly' | 'annual' | 'irregular';
}

/** Known SaaS / streaming / membership brands — safe to flag with 2+ hits. */
const SUB_HINTS = [
  'netflix',
  'spotify',
  'hulu',
  'disney',
  'apple.com/bill',
  'apple.com',
  'icloud',
  'youtube',
  'amazon prime',
  'prime video',
  'adobe',
  'microsoft 365',
  'office 365',
  'dropbox',
  'github',
  'openai',
  'chatgpt',
  'anthropic',
  'cursor',
  'notion',
  'slack',
  'gym',
  'planet fitness',
  'peloton',
  'whoop',
  'audible',
  'paramount',
  'hbo',
  'max.com',
  'crunchyroll',
  'nytimes',
  'washington post',
  'patreon',
  'onlyfans',
  'subscription',
  'membership',
  'recurring',
] as const;

/**
 * PFC primaries that are almost never true subscriptions (repeat dining / retail).
 * Groceries are survival and already filtered by intent; restaurants live here.
 */
const NEVER_SUB_PFC_PRIMARY = new Set([
  'FOOD_AND_DRINK',
  'GENERAL_MERCHANDISE',
  'TRAVEL',
  'TRANSPORTATION',
  'HOME_IMPROVEMENT',
]);

/** Merchant / name fragments that are retail or dining, not memberships. */
const NEVER_SUB_MERCHANT_HINTS = [
  'restaurant',
  'cafe',
  'coffee',
  'starbucks',
  'mcdonald',
  'chipotle',
  'roadhouse',
  'steakhouse',
  'grill',
  'pizza',
  'burger',
  'taco',
  'sushi',
  'diner',
  'uber eats',
  'ubereats',
  'doordash',
  'door dash',
  'grubhub',
  'postmates',
  'target',
  'walmart',
  'costco',
  'amazon.com',
  'amzn',
  'amphitheater',
  'amphitheatre',
  'cinema',
  'theater',
  'theatre',
  'concert',
  'ticketmaster',
  'eyewear',
  'optic',
  'dentist',
  'veterinary',
  'vet ',
] as const;

function isLifestyleOutflow(tx: LeakTx): boolean {
  const amt = Number(tx.amount || 0);
  if (amt <= 0 || tx.pending || isExcludedFromBurn(tx)) return false;
  const intent = resolveIntent(tx);
  return intent === 'survival' || intent === 'creep';
}

/** Discretionary / creep only — survival bills (SRP, rent, etc.) are not "leaks". */
function isDiscretionaryOutflow(tx: LeakTx): boolean {
  const amt = Number(tx.amount || 0);
  if (amt <= 0 || tx.pending || isExcludedFromBurn(tx)) return false;
  return resolveIntent(tx) === 'creep';
}

function isInflow(tx: LeakTx): boolean {
  const amt = Number(tx.amount || 0);
  if (amt >= 0 || tx.pending) return false;
  const intent = resolveIntent(tx);
  return intent !== 'transfer';
}

function merchantBlob(tx: LeakTx): string {
  return `${tx.name || ''} ${tx.merchant_name || ''}`.toLowerCase();
}

function isKnownSubscriptionMerchant(key: string, displayName: string, blob: string): boolean {
  const hay = `${key} ${displayName} ${blob}`.toLowerCase();
  return SUB_HINTS.some((h) => hay.includes(h));
}

/** Retail / dining / experiential spend — not a membership even if it repeats. */
export function isNonSubscriptionSpend(tx: LeakTx): boolean {
  const cat = (effectiveCategory(tx) || '').toUpperCase();
  const primary = pfcPrimaryFromCategory(cat);
  if (NEVER_SUB_PFC_PRIMARY.has(primary)) return true;
  // Explicit restaurant / bar detailed codes under FOOD_AND_DRINK.
  if (cat.includes('RESTAURANT') || cat.includes('COFFEE') || cat.includes('BAR')) return true;

  const blob = merchantBlob(tx);
  return NEVER_SUB_MERCHANT_HINTS.some((h) => blob.includes(h));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function amountVarianceOk(amounts: number[], maxRelDev: number): boolean {
  const avg = amounts.reduce((s, a) => s + a, 0) / amounts.length;
  if (avg <= 0) return false;
  return amounts.every((a) => Math.abs(a - avg) / avg <= maxRelDev);
}

export function computeSavingsRatio(
  transactions: LeakTx[],
  windowDays = 30
): SavingsRatioResult {
  const since = new Date();
  since.setDate(since.getDate() - windowDays);

  let netInflow = 0;
  let operationalOutflow = 0;

  for (const tx of transactions) {
    const d = new Date(tx.date);
    if (Number.isNaN(d.getTime()) || d < since) continue;
    const amt = Number(tx.amount || 0);
    if (isInflow(tx)) netInflow += Math.abs(amt);
    if (isLifestyleOutflow(tx)) operationalOutflow += amt;
  }

  const monthlySavings = netInflow - operationalOutflow;
  const rate = netInflow > 0 ? (monthlySavings / netInflow) * 100 : null;

  return {
    window_days: windowDays,
    net_inflow: round2(netInflow),
    operational_outflow: round2(operationalOutflow),
    monthly_savings: round2(monthlySavings),
    monthly_savings_rate_pct: rate == null ? null : round2(rate),
    annualized_savings: round2(monthlySavings * (365 / windowDays)),
  };
}

/**
 * Recurring discretionary leaks that look like subscriptions.
 *
 * Paths (tenant-agnostic):
 * 1. Known sub brand → ≥2 hits, tight amount variance, monthly (25–40d) or annual (300–400d) gap
 * 2. Unknown merchant → ≥3 hits, monthly gap only, tighter variance, not dining/retail PFC/name
 *
 * One-off / reimbursed / business already excluded via isExcludedFromBurn.
 */
export function detectSubscriptionLeaks(
  transactions: LeakTx[],
  windowDays = 120
): SubscriptionLeak[] {
  const since = new Date();
  since.setDate(since.getDate() - windowDays);

  const groups = new Map<string, { name: string; amounts: number[]; dates: string[] }>();

  for (const tx of transactions) {
    // Creep only; respect one-off / reimbursed / business exclusions.
    if (!isDiscretionaryOutflow(tx)) continue;
    if (isNonSubscriptionSpend(tx)) continue;

    const d = new Date(tx.date);
    if (Number.isNaN(d.getTime()) || d < since) continue;

    const amt = Number(tx.amount || 0);
    // Typical consumer sub band; gyms/family plans can run higher.
    if (amt < 3 || amt > 250) continue;

    const key = merchantNetKey(tx.name, tx.merchant_name);
    const g = groups.get(key) || {
      name: tx.merchant_name || tx.name || key,
      amounts: [],
      dates: [],
    };
    g.amounts.push(amt);
    g.dates.push(tx.date);
    groups.set(key, g);
  }

  const leaks: SubscriptionLeak[] = [];

  for (const [key, g] of groups) {
    const blob = g.name.toLowerCase();
    const known = isKnownSubscriptionMerchant(key, g.name, blob);

    const minHits = known ? 2 : 3;
    if (g.amounts.length < minHits) continue;

    // Known brands: allow 35% variance; unknowns need tighter stability.
    if (!amountVarianceOk(g.amounts, known ? 0.35 : 0.2)) continue;

    const sortedDates = [...g.dates].sort();
    const gaps: number[] = [];
    for (let i = 1; i < sortedDates.length; i++) {
      const a = new Date(sortedDates[i - 1]).getTime();
      const b = new Date(sortedDates[i]).getTime();
      gaps.push((b - a) / (1000 * 60 * 60 * 24));
    }
    const medianGap = median(gaps);

    let cadence: SubscriptionLeak['cadence'] | null = null;
    let estimatedMonthly = 0;

    if (medianGap >= 25 && medianGap <= 40) {
      cadence = 'monthly';
      estimatedMonthly = g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length;
    } else if (known && medianGap >= 300 && medianGap <= 400) {
      cadence = 'annual';
      estimatedMonthly = g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length / 12;
    } else if (known && medianGap >= 6 && medianGap <= 9 && g.amounts.length >= 3) {
      // Weekly memberships (some gyms / boxes).
      cadence = 'monthly';
      estimatedMonthly = (g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length) * (30 / medianGap);
    }

    // No loose "gap < 45 ⇒ monthly" fallback — that pulled in restaurants.
    if (!cadence) continue;

    const avg = g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length;
    const lastIdx = sortedDates.length - 1;
    leaks.push({
      merchant_key: key,
      display_name: g.name,
      occurrences: g.amounts.length,
      avg_amount: round2(avg),
      last_amount: round2(g.amounts[g.amounts.length - 1]),
      last_date: sortedDates[lastIdx],
      estimated_monthly: round2(estimatedMonthly),
      estimated_annual: round2(estimatedMonthly * 12),
      cadence,
    });
  }

  return leaks
    .sort((a, b) => b.estimated_annual - a.estimated_annual)
    .slice(0, 12);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Normalize for tests / UI labels. */
export function leakMerchantLabel(name: string): string {
  return normalizeMerchantKey(name) || name;
}
