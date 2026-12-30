/**
 * Survival Floor hygiene: credit/reimbursement netting, insurance↔sinking-pad
 * de-duplication, and uncertain correlation proposals for user confirm.
 */

import {
  effectiveCategory,
  isSurvivalSpend,
  isWithinWindow,
} from '@/lib/analytics/intent';
import {
  isInsuranceMerchant,
  isP2PName,
  merchantDisplayName,
  merchantNetKey,
  normalizeMerchantKey,
} from '@/lib/analytics/merchants';
import type { ClassificationRule, ReimbursementAllocation } from '@/lib/analytics/classification';
import {
  applyExplicitReimbursement,
  applyPersonPool,
  remainingCreditPools,
} from '@/lib/analytics/split-netting';
/** Keep in sync with survival-floor DEFAULT window (avoid circular import). */
export const SURVIVAL_NET_WINDOW_DAYS = 90;

export interface NettableTx {
  id?: string;
  amount: number | string | null;
  date?: string | null;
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
  reimbursement_tx_id?: string | null;
  account_id?: string | null;
  user_spend_category?: string | null;
  learned_spend_category?: string | null;
  learned_intent?: string | null;
  linked_card_payoff?: boolean | null;
  reimbursed_amount?: number | null;
}

export interface NamedSinkingFund {
  fund_name?: string | null;
  target_amount: number | string | null;
  recurring_schedule: string | null;
}

export interface SurvivalCorrelationCandidate {
  credit_id: string;
  credit_name: string;
  credit_date: string;
  credit_amount: number;
  confidence: 'high' | 'medium';
  reason: string;
}

/** One charge with ranked possible credits for the user to pick or dismiss. */
export interface SurvivalCorrelationGroup {
  outflow_id: string;
  outflow_name: string;
  outflow_date: string;
  outflow_amount: number;
  candidates: SurvivalCorrelationCandidate[];
}

/** Flat pair shape (tests / legacy). Prefer `correlation_groups` in UI. */
export interface SurvivalCorrelationProposal extends SurvivalCorrelationCandidate {
  id: string;
  outflow_id: string;
  outflow_name: string;
  outflow_date: string;
  outflow_amount: number;
}

/** Persisted "not related" — creditId null dismisses the whole outflow. */
export interface CorrelationDismissal {
  outflowId: string;
  creditId: string | null;
}

export interface NettedSurvivalResult {
  /** Net survival outflow after credits / insurance-pad suppression (window total). */
  survival_spend: number;
  covered_days: number;
  /** Gross survival before netting (debug / education). */
  gross_survival_spend: number;
  /** Amount removed by same-merchant or linked reimbursement credits. */
  credit_netted: number;
  /** Amount removed because an insurance sinking pad already covers insurers. */
  insurance_suppressed: number;
  insurance_pad_active: boolean;
  /** Uncertain matches — ask the user before linking (flat best-per-outflow). */
  proposals: SurvivalCorrelationProposal[];
  /** Charge → list of possible credits (preferred UI). */
  correlation_groups: SurvivalCorrelationGroup[];
  /** Per-merchant net amounts still counting toward the floor. */
  merchant_nets: {
    merchant_key: string;
    display_name: string;
    amount: number;
    count: number;
  }[];
}

const INSURANCE_FUND_HINTS = [
  'insurance',
  'geico',
  'root',
  'progressive',
  'state farm',
  'allstate',
  'usaa',
  'vehicle ins',
  'auto ins',
  'car ins',
  'premium',
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isInsuranceLikeTx(tx: NettableTx): boolean {
  if (isInsuranceMerchant(tx.name, tx.merchant_name)) return true;
  return (effectiveCategory(tx) || '').toUpperCase().includes('INSURANCE');
}

export function sinkingFundCoversInsurance(funds: NamedSinkingFund[]): boolean {
  return funds.some((f) => {
    const name = (f.fund_name || '').toLowerCase();
    if (!name) return false;
    return INSURANCE_FUND_HINTS.some((h) => name.includes(h));
  });
}

function amountClose(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  return diff <= 5 || diff / Math.max(a, b, 1) <= 0.05;
}

function tokenOverlap(a: string, b: string): boolean {
  const ta = new Set(
    normalizeMerchantKey(a)
      .split(' ')
      .filter((t) => t.length >= 3 && t !== 'the' && t !== 'and')
  );
  const tb = normalizeMerchantKey(b)
    .split(' ')
    .filter((t) => t.length >= 3);
  return tb.some((t) => ta.has(t));
}

function daysBetween(a: string, b: string): number {
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (Number.isNaN(da) || Number.isNaN(db)) return 999;
  return Math.abs(da - db) / (1000 * 60 * 60 * 24);
}

function pushProposalsForOutflow(
  tx: NettableTx,
  net: number,
  mKey: string,
  creditRows: { id: string; amount: number; date: string; name: string; key: string }[],
  usedCreditIds: Set<string>,
  proposals: SurvivalCorrelationProposal[]
) {
  if (!tx.id) return;
  const outflowName = `${tx.name || ''} ${tx.merchant_name || ''}`;
  for (const credit of creditRows) {
    if (usedCreditIds.has(credit.id)) continue;
    if (credit.key === mKey) continue; // strong same-merchant path handles these
    const halfMatch = amountClose(net / 2, credit.amount) || amountClose(net, credit.amount / 2);
    if (!amountClose(net, credit.amount) && !(halfMatch && isP2PName(credit.name))) continue;
    if (daysBetween(tx.date || '', credit.date) > 60) continue;

    const nameHit =
      tokenOverlap(outflowName, credit.name) ||
      tokenOverlap(outflowName, credit.key) ||
      (isInsuranceLikeTx(tx) &&
        (credit.name.toLowerCase().includes('refund') ||
          credit.name.toLowerCase().includes('credit') ||
          credit.name.toLowerCase().includes('insurance') ||
          INSURANCE_FUND_HINTS.some((h) => credit.name.toLowerCase().includes(h))));

    if (!nameHit && Math.abs(net - credit.amount) > 1 && net < 50) continue;

    proposals.push({
      id: `${tx.id}:${credit.id}`,
      outflow_id: tx.id,
      outflow_name: tx.merchant_name || tx.name || mKey,
      outflow_date: tx.date || '',
      outflow_amount: round2(net),
      credit_id: credit.id,
      credit_name: credit.name,
      credit_date: credit.date,
      credit_amount: round2(credit.amount),
      confidence: nameHit ? 'high' : 'medium',
      reason: nameHit
        ? 'Similar amount and matching name/insurance hints across accounts — is this a reimbursement?'
        : 'Similar amount and nearby date across accounts — is this the same event (refund / reversal)?',
    });
  }
}

function isOutflowDismissed(outflowId: string, dismissals: CorrelationDismissal[]): boolean {
  return dismissals.some((d) => d.outflowId === outflowId && d.creditId == null);
}

function isPairDismissed(
  outflowId: string,
  creditId: string,
  dismissals: CorrelationDismissal[]
): boolean {
  return dismissals.some(
    (d) =>
      d.outflowId === outflowId &&
      (d.creditId == null || d.creditId === creditId)
  );
}

function candidateRank(c: SurvivalCorrelationCandidate, outflowAmount: number): number {
  return (
    (c.confidence === 'high' ? 2 : 1) -
    Math.abs(outflowAmount - c.credit_amount) / Math.max(outflowAmount, 1)
  );
}

/**
 * Net survival outflows in-window. Auto-applies strong credit matches;
 * returns medium/high proposals when a human should confirm.
 */
export function netSurvivalSpend(
  transactions: NettableTx[],
  sinkingFunds: NamedSinkingFund[],
  opts?: {
    now?: Date;
    windowDays?: number;
    dismissals?: CorrelationDismissal[];
    maxCandidatesPerOutflow?: number;
    rules?: ClassificationRule[];
    reimbursements?: ReimbursementAllocation[];
  }
): NettedSurvivalResult {
  const now = opts?.now ?? new Date();
  const windowDays = opts?.windowDays ?? SURVIVAL_NET_WINDOW_DAYS;
  const dismissals = opts?.dismissals ?? [];
  const maxCandidates = opts?.maxCandidatesPerOutflow ?? 5;
  const windowStart = new Date(now);
  windowStart.setDate(windowStart.getDate() - windowDays);

  const insurancePadActive = sinkingFundCoversInsurance(sinkingFunds);

  const inWindow = transactions.filter((tx) => isWithinWindow(tx.date, windowStart));
  const rules = opts?.rules ?? [];
  const reimbursements = opts?.reimbursements ?? [];
  const leftoverCredits = remainingCreditPools(inWindow, reimbursements);

  // Credits (Plaid negative = money in) — any account, for cross-account refunds.
  const creditById = leftoverCredits.byId;
  const creditByMerchant = leftoverCredits.byKey;
  const creditRows: {
    id: string;
    amount: number;
    date: string;
    name: string;
    key: string;
  }[] = [];

  for (const tx of inWindow) {
    if (tx.pending) continue;
    const amt = Number(tx.amount || 0);
    if (amt >= 0) continue;
    const id = tx.id || '';
    const leftover = id ? creditById.get(id) || 0 : Math.abs(amt);
    if (leftover <= 0) continue;
    const key = merchantNetKey(tx.name, tx.merchant_name);
    const name = tx.merchant_name || tx.name || merchantDisplayName(tx.name, tx.merchant_name);
    const date = tx.date || '';
    if (id) {
      creditRows.push({ id, amount: leftover, date, name, key });
    }
  }

  let oldestMs: number | null = null;
  let newestMs: number | null = null;
  let gross = 0;
  let creditNetted = 0;
  let insuranceSuppressed = 0;
  const proposals: SurvivalCorrelationProposal[] = [];
  const usedCreditIds = new Set<string>();
  const merchantMap = new Map<string, { name: string; amount: number; count: number }>();

  const survivalOutflows = inWindow.filter((tx) => isSurvivalSpend(tx));

  for (const tx of survivalOutflows) {
    const raw = Number(tx.amount || 0);
    if (raw <= 0) continue;
    gross += raw;

    const parsed = tx.date ? new Date(tx.date).getTime() : NaN;
    if (!Number.isNaN(parsed)) {
      if (oldestMs == null || parsed < oldestMs) oldestMs = parsed;
      if (newestMs == null || parsed > newestMs) newestMs = parsed;
    }

    const mKey = merchantNetKey(tx.name, tx.merchant_name);
    const suppressForPad = insurancePadActive && isInsuranceLikeTx(tx);

    // Planned insurance pad owns insurer premiums — don't also annualize Root/Geico txs.
    // Still scan for refund correlations so the user can mark reimbursed for burn hygiene.
    if (suppressForPad) {
      insuranceSuppressed += raw;
      if (tx.id && !tx.reimbursement_tx_id && !isOutflowDismissed(tx.id, dismissals)) {
        pushProposalsForOutflow(tx, raw, mKey, creditRows, usedCreditIds, proposals);
      }
      continue;
    }

    let net = raw;

    const explicit = applyExplicitReimbursement(tx, net, creditById);
    net = explicit.net;
    creditNetted += explicit.applied;
    if (tx.reimbursement_tx_id) usedCreditIds.add(tx.reimbursement_tx_id);

    // Same-merchant credit pool (cross-account Root charge ↔ Root refund).
    const available = creditByMerchant.get(mKey) || 0;
    if (net > 0.009 && available > 0) {
      const applied = Math.min(net, available);
      net -= applied;
      creditNetted += applied;
      creditByMerchant.set(mKey, available - applied);
    }

    const pooled = applyPersonPool(tx, net, rules, creditByMerchant);
    net = pooled.net;
    creditNetted += pooled.applied;

    if (net <= 0.009) continue;

    // Uncertain correlations → ask user (do not auto-net).
    if (tx.id && !tx.reimbursement_tx_id && !isOutflowDismissed(tx.id, dismissals)) {
      pushProposalsForOutflow(tx, net, mKey, creditRows, usedCreditIds, proposals);
    }

    const display = merchantDisplayName(tx.name, tx.merchant_name);
    const g = merchantMap.get(mKey) || { name: display, amount: 0, count: 0 };
    g.amount += net;
    g.count += 1;
    merchantMap.set(mKey, g);
  }

  // Group by outflow → ranked credit list (skip dismissed pairs / whole outflows).
  const byOutflow = new Map<string, SurvivalCorrelationGroup>();
  for (const p of proposals) {
    if (isPairDismissed(p.outflow_id, p.credit_id, dismissals)) continue;
    const group = byOutflow.get(p.outflow_id) || {
      outflow_id: p.outflow_id,
      outflow_name: p.outflow_name,
      outflow_date: p.outflow_date,
      outflow_amount: p.outflow_amount,
      candidates: [],
    };
    if (!group.candidates.some((c) => c.credit_id === p.credit_id)) {
      group.candidates.push({
        credit_id: p.credit_id,
        credit_name: p.credit_name,
        credit_date: p.credit_date,
        credit_amount: p.credit_amount,
        confidence: p.confidence,
        reason: p.reason,
      });
    }
    byOutflow.set(p.outflow_id, group);
  }

  const correlation_groups = [...byOutflow.values()]
    .map((g) => ({
      ...g,
      candidates: [...g.candidates]
        .sort((a, b) => candidateRank(b, g.outflow_amount) - candidateRank(a, g.outflow_amount))
        .slice(0, maxCandidates),
    }))
    .filter((g) => g.candidates.length > 0)
    .slice(0, 8);

  const flatProposals: SurvivalCorrelationProposal[] = correlation_groups.map((g) => {
    const best = g.candidates[0];
    return {
      id: `${g.outflow_id}:${best.credit_id}`,
      outflow_id: g.outflow_id,
      outflow_name: g.outflow_name,
      outflow_date: g.outflow_date,
      outflow_amount: g.outflow_amount,
      ...best,
    };
  });

  let coveredDays = windowDays;
  if (oldestMs != null && newestMs != null) {
    const spanDays = Math.floor((newestMs - oldestMs) / (1000 * 60 * 60 * 24)) + 1;
    coveredDays = Math.max(7, Math.min(windowDays, spanDays));
  }

  const merchant_nets = [...merchantMap.entries()]
    .map(([merchant_key, g]) => ({
      merchant_key,
      display_name: g.name,
      amount: round2(g.amount),
      count: g.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  const survival_spend = round2(merchant_nets.reduce((s, m) => s + m.amount, 0));

  return {
    survival_spend,
    covered_days: coveredDays,
    gross_survival_spend: round2(gross),
    credit_netted: round2(creditNetted),
    insurance_suppressed: round2(insuranceSuppressed),
    insurance_pad_active: insurancePadActive,
    proposals: flatProposals,
    correlation_groups,
    merchant_nets,
  };
}
