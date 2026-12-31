import { getServiceSupabase } from '@/lib/supabase-admin';
import {
  accountNeedsInvestmentReview,
  guessGodModeRole,
  isLikelyCashOrDebtAccount,
  type GodModeRole,
} from '@/lib/lab/god-mode/account-roles';
import { statementBalanceMismatch, type StatementPerformance } from '@/lib/lab/god-mode/statement';
import { employee401kLimit } from '@/lib/tax/contribution-limits';
import {
  compoundingSnapshot,
  concentration,
  mixGaps,
  mixWeights,
  roiFromCostBasis,
  roiFromStatementReturn,
  scoreHealth,
  type MixWeights,
  type SleevePolicy,
} from '@/lib/lab/god-mode/engine';
import {
  buildRecommendations,
  buildSynopsis,
  defaultPolicy,
  sleeveLabel,
  type Recommendation,
  type SleeveAdvisor,
} from '@/lib/lab/god-mode/advisor';
import {
  annualizeYtd,
  resolveEmployeeYtd,
  resolveEmployerMatch,
  resolveLongTermDeposits,
} from '@/lib/lab/god-mode/sources';

export type GodModeHolding = {
  id: string;
  symbol: string | null;
  name: string | null;
  quantity: number;
  market_value: number;
  price: number | null;
  cost_basis: number | null;
  source: 'plaid' | 'statement';
  as_of: string | null;
};

export type GodModeSleeve = {
  role: '401k' | 'long_term';
  account_id: string | null;
  account_name: string | null;
  plaid_account_id: string | null;
  balance: number;
  holdings: GodModeHolding[];
  holdings_source: 'plaid' | 'statement' | 'missing';
  holdings_missing: boolean;
  holdings_sum: number;
  balance_mismatch: boolean;
  as_of: string | null;
  stale: boolean;
  performance: StatementPerformance | null;
};

export type MappableAccount = {
  id: string;
  account_name: string;
  custom_name: string | null;
  account_type: string;
  account_subtype: string | null;
  current_balance: number;
  suggested_role: GodModeRole | null;
  mapped_role: GodModeRole | null;
  needs_review: boolean;
};

const STALE_DAYS = 45;

function isStale(asOf: string | null): boolean {
  if (!asOf) return false;
  const ts = Date.parse(asOf);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts > STALE_DAYS * 24 * 60 * 60 * 1000;
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapPerformance(row: Record<string, unknown> | null | undefined): StatementPerformance | null {
  if (!row) return null;
  return {
    beginning_value: numOrNull(row.beginning_value),
    ending_value: numOrNull(row.ending_value),
    employee_contributions: numOrNull(row.employee_contributions),
    employer_contributions: numOrNull(row.employer_contributions),
    deposits: numOrNull(row.deposits),
    deposits_ytd: numOrNull(row.deposits_ytd),
    withdrawals: numOrNull(row.withdrawals),
    market_change: numOrNull(row.market_change),
    market_change_ytd: numOrNull(row.market_change_ytd),
    personal_return_pct: numOrNull(row.personal_return_pct),
    cost_basis: numOrNull(row.cost_basis),
    unrealized_gain: numOrNull(row.unrealized_gain),
    dividends: numOrNull(row.dividends),
    vested_balance: numOrNull(row.vested_balance),
    period_label: row.period_label ? String(row.period_label) : null,
  };
}

function trailingDeposits(
  rows: { account_id?: string | null; amount?: number | string | null; type?: string | null; subtype?: string | null; name?: string | null }[],
  plaidAccountId: string | null
): { amount: number | null; label: string } {
  if (!plaidAccountId) {
    return { amount: null, label: 'Long-term deposits unavailable: account is not mapped.' };
  }
  const mine = rows.filter((r) => String(r.account_id || '') === plaidAccountId);
  if (mine.length === 0) {
    return {
      amount: null,
      label: 'Long-term deposits unavailable: investment transactions only cover a short Plaid window.',
    };
  }
  let deposits = 0;
  let hits = 0;
  for (const row of mine) {
    const subtype = `${row.subtype || ''} ${row.type || ''} ${row.name || ''}`.toLowerCase();
    const amount = Number(row.amount || 0);
    const looksDeposit =
      /deposit|contribution|transfer in/.test(subtype) ||
      ((row.type || '').toLowerCase() === 'cash' && amount < 0);
    if (!looksDeposit) continue;
    deposits += Math.abs(amount);
    hits += 1;
  }
  if (hits === 0) {
    return {
      amount: 0,
      label: 'No deposits found in the short Plaid investment-transaction window. Not a full-year contribution total.',
    };
  }
  return {
    amount: deposits,
    label: 'Trailing Plaid window only (about 30 days). Not calendar-year contributions.',
  };
}

export async function loadGodModeDesk(userId: string): Promise<{
  accounts: MappableAccount[];
  review_accounts: MappableAccount[];
  mapped_accounts: MappableAccount[];
  sleeves: { '401k': GodModeSleeve; long_term: GodModeSleeve };
  policies: { '401k': SleevePolicy; long_term: SleevePolicy };
  contribution: {
    ytd_employee: number | null;
    ytd_match: number | null;
    last_pay_date: string | null;
    remaining_401k_room: number | null;
    irs_401k_limit: number | null;
    employee_source: string | null;
    match_source: string | null;
    employee_as_of: string | null;
    match_as_of: string | null;
  };
  advisor: {
    synopsis: string;
    health: { status: string; reasons: string[] };
    combined_value: number;
    sleeves: Record<'401k' | 'long_term', SleeveAdvisor & { mix: MixWeights | null }>;
    compounding: ReturnType<typeof compoundingSnapshot> | null;
    recommendations: Recommendation[];
    statement_refresh_needed: boolean;
  };
  recommendations: string[];
}> {
  const supabase = getServiceSupabase();
  const [
    { data: accounts },
    { data: roles },
    { data: plaidHoldings },
    statementHoldingsResult,
    performanceResult,
    { data: stub },
    { data: policyRows },
    { data: profile },
    { data: investTx },
  ] = await Promise.all([
    supabase.from('financial_accounts').select('*').eq('user_id', userId),
    supabase.from('lab_account_roles').select('financial_account_id, role').eq('user_id', userId),
    supabase
      .from('investment_holdings')
      .select('id, symbol, name, quantity, institution_value, institution_price, cost_basis, account_id, synced_at')
      .eq('user_id', userId),
    supabase
      .from('lab_statement_holdings')
      .select('id, financial_account_id, symbol, name, quantity, price, market_value, cost_basis, as_of')
      .eq('user_id', userId),
    supabase.from('lab_statement_performance').select('*').eq('user_id', userId),
    supabase
      .from('paystub_records')
      .select('pay_date, ytd_employee_deferrals, pre_tax_401k, post_tax_roth_401k')
      .eq('user_id', userId)
      .order('pay_date', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('lab_sleeve_policies')
      .select('role, equity_pct, bonds_pct, cash_pct, other_pct, notes')
      .eq('user_id', userId),
    supabase.from('user_financial_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('investment_transactions')
      .select('account_id, amount, type, subtype, name, date')
      .eq('user_id', userId),
  ]);

  let statementHoldings = statementHoldingsResult.data;
  if (statementHoldingsResult.error) {
    const fallback = await supabase
      .from('lab_statement_holdings')
      .select('id, financial_account_id, symbol, name, quantity, price, market_value, as_of')
      .eq('user_id', userId);
    statementHoldings = (fallback.data || []).map((row) => ({ ...row, cost_basis: null }));
  }
  const performanceRows = performanceResult.error ? [] : performanceResult.data;

  const roleByAccount = new Map(
    (roles || []).map((row) => [String(row.financial_account_id), row.role as GodModeRole])
  );

  const liveAccounts = (accounts || []).filter(
    (a) => !a.exclude_from_net_worth && (a.status || 'active') !== 'paid_off'
  );

  const ignoreRows = liveAccounts
    .filter((a) => !roleByAccount.has(String(a.id)) && isLikelyCashOrDebtAccount({
      id: String(a.id),
      account_name: a.account_name,
      custom_name: a.custom_name,
      account_type: a.account_type,
      account_subtype: a.account_subtype,
    }))
    .map((a) => ({
      user_id: userId,
      financial_account_id: String(a.id),
      role: 'ignore' as const,
      updated_at: new Date().toISOString(),
    }));

  if (ignoreRows.length > 0) {
    await supabase.from('lab_account_roles').upsert(ignoreRows, {
      onConflict: 'user_id,financial_account_id',
    });
    for (const row of ignoreRows) roleByAccount.set(row.financial_account_id, 'ignore');
  }

  const mappable: MappableAccount[] = liveAccounts.map((a) => {
    const mapped = roleByAccount.get(String(a.id)) || null;
    const like = {
      id: String(a.id),
      account_name: a.account_name,
      custom_name: a.custom_name,
      account_type: a.account_type,
      account_subtype: a.account_subtype,
    };
    return {
      id: String(a.id),
      account_name: String(a.account_name || ''),
      custom_name: (a.custom_name as string | null) || null,
      account_type: String(a.account_type || ''),
      account_subtype: (a.account_subtype as string | null) || null,
      current_balance: Number(a.current_balance || 0),
      suggested_role: guessGodModeRole(like),
      mapped_role: mapped,
      needs_review: accountNeedsInvestmentReview(like, mapped),
    };
  });

  const pickAccount = (role: '401k' | 'long_term') =>
    mappable.find((a) => a.mapped_role === role) || null;

  const performanceByAccount = new Map(
    (performanceRows || []).map((row) => [String(row.financial_account_id), mapPerformance(row as Record<string, unknown>)])
  );

  const buildSleeve = (role: '401k' | 'long_term'): GodModeSleeve => {
    const account = pickAccount(role);
    if (!account) {
      return {
        role,
        account_id: null,
        account_name: null,
        plaid_account_id: null,
        balance: 0,
        holdings: [],
        holdings_source: 'missing',
        holdings_missing: true,
        holdings_sum: 0,
        balance_mismatch: false,
        as_of: null,
        stale: false,
        performance: null,
      };
    }

    const raw = liveAccounts.find((a) => String(a.id) === account.id);
    const plaidId = String(raw?.plaid_account_id || '');
    const plaidRows = (plaidHoldings || []).filter((h) => String(h.account_id) === plaidId);
    const statementRows = (statementHoldings || []).filter(
      (h) => String(h.financial_account_id) === account.id
    );

    let holdings: GodModeHolding[] = [];
    let source: GodModeSleeve['holdings_source'] = 'missing';
    if (statementRows.length > 0) {
      source = 'statement';
      holdings = statementRows.map((h) => ({
        id: String(h.id),
        symbol: (h.symbol as string | null) || null,
        name: (h.name as string | null) || null,
        quantity: Number(h.quantity || 0),
        market_value: Number(h.market_value || 0),
        price: h.price == null ? null : Number(h.price),
        cost_basis: 'cost_basis' in h && h.cost_basis != null ? Number(h.cost_basis) : null,
        source: 'statement',
        as_of: (h.as_of as string | null) || null,
      }));
    } else if (plaidRows.length > 0) {
      source = 'plaid';
      holdings = plaidRows.map((h) => ({
        id: String(h.id),
        symbol: (h.symbol as string | null) || null,
        name: (h.name as string | null) || null,
        quantity: Number(h.quantity || 0),
        market_value: Number(h.institution_value || 0),
        price: h.institution_price == null ? null : Number(h.institution_price),
        cost_basis: h.cost_basis == null ? null : Number(h.cost_basis),
        source: 'plaid',
        as_of: h.synced_at ? String(h.synced_at).slice(0, 10) : null,
      }));
    }

    const holdings_sum = holdings.reduce((s, h) => s + Math.max(0, h.market_value), 0);
    const holdings_missing = holdings.length === 0 && account.current_balance > 0;
    const as_of = holdings[0]?.as_of || null;
    return {
      role,
      account_id: account.id,
      account_name: account.custom_name || account.account_name,
      plaid_account_id: plaidId || null,
      balance: account.current_balance,
      holdings,
      holdings_source: holdings_missing ? 'missing' : source,
      holdings_missing,
      holdings_sum,
      balance_mismatch:
        !holdings_missing && statementBalanceMismatch(holdings_sum, account.current_balance),
      as_of,
      stale: !holdings_missing && isStale(as_of),
      performance: performanceByAccount.get(account.id) || null,
    };
  };

  const sleeves = {
    '401k': buildSleeve('401k'),
    long_term: buildSleeve('long_term'),
  };

  const policyByRole = new Map(
    (policyRows || []).map((row) => [String(row.role), row as Partial<SleevePolicy>])
  );
  const policies = {
    '401k': defaultPolicy('401k', policyByRole.get('401k')),
    long_term: defaultPolicy('long_term', policyByRole.get('long_term')),
  };

  const kPerf = sleeves['401k'].performance;
  const ltPerf = sleeves.long_term.performance;
  const employee = resolveEmployeeYtd({
    statementEmployee: kPerf?.employee_contributions ?? null,
    statementAsOf: sleeves['401k'].as_of,
    institutionEmployee: numOrNull(profile?.retirement_ytd_employee),
    institutionAsOf: profile?.retirement_ytd_as_of ? String(profile.retirement_ytd_as_of) : null,
    stubEmployee: numOrNull(stub?.ytd_employee_deferrals),
    stubPayDate: stub?.pay_date ? String(stub.pay_date) : null,
  });
  const match = resolveEmployerMatch({
    statementMatch: kPerf?.employer_contributions ?? null,
    statementAsOf: sleeves['401k'].as_of,
    institutionMatch: numOrNull(profile?.retirement_ytd_employer),
    institutionAsOf: profile?.retirement_ytd_as_of ? String(profile.retirement_ytd_as_of) : null,
  });
  const ytdEmployee = employee.amount;
  const ytdMatch = match.amount;

  const age = profile?.current_age == null ? null : Number(profile.current_age);
  const irsLimit = employee401kLimit(age);
  const remainingRoom = ytdEmployee == null ? null : Math.max(0, irsLimit - ytdEmployee);
  const plaidDeposits = trailingDeposits(investTx || [], sleeves.long_term.plaid_account_id);
  const longTermDeposits = resolveLongTermDeposits({
    performance: ltPerf,
    asOf: sleeves.long_term.as_of,
    plaidAmount: plaidDeposits.amount,
    plaidLabel: plaidDeposits.label,
  });

  const buildAdvisorSleeve = (role: '401k' | 'long_term'): SleeveAdvisor => {
    const sleeve = sleeves[role];
    const ready = Boolean(sleeve.account_id) && !sleeve.holdings_missing;
    const mix = ready ? mixWeights(sleeve.holdings) : null;
    const policy = policies[role];
    const perf = sleeve.performance;
    const statementRoi = roiFromStatementReturn({
      personalReturnPct: perf?.personal_return_pct ?? null,
      costBasis: perf?.cost_basis ?? null,
      marketValue: sleeve.holdings_sum || sleeve.balance,
      unrealizedGain: perf?.unrealized_gain ?? null,
      kind: role,
    });
    const costRoi = roiFromCostBasis(
      sleeve.holdings.map((h) => ({
        symbol: h.symbol,
        name: h.name,
        market_value: h.market_value,
        cost_basis: h.cost_basis,
      }))
    );
    const growthValue =
      role === '401k'
        ? perf?.market_change ?? null
        : perf?.market_change_ytd ?? perf?.market_change ?? perf?.unrealized_gain ?? null;
    return {
      role,
      label: sleeveLabel(role),
      mapped: Boolean(sleeve.account_id),
      holdings_ready: ready,
      mix,
      mix_scored: Boolean(mix),
      gaps: mix ? mixGaps(mix, policy) : [],
      concentration: ready ? concentration(sleeve.holdings) : { top_label: null, top_pct: 0 },
      roi: statementRoi || costRoi,
      contributions:
        role === '401k'
          ? {
              ytd: ytdEmployee == null && ytdMatch == null ? null : (ytdEmployee || 0) + (ytdMatch || 0),
              label: `${employee.label} ${match.label}`,
            }
          : {
              ytd: longTermDeposits.amount,
              label: longTermDeposits.label,
            },
      growth: {
        growth: growthValue,
        label:
          growthValue == null
            ? 'Market-value change unavailable until the statement summary is confirmed.'
            : role === '401k'
              ? '401(k) statement change in market value for the statement period. Contributions are listed separately.'
              : 'Fidelity statement change in investment value, year-to-date when printed.',
      },
    };
  };

  const advisorSleeves = {
    '401k': buildAdvisorSleeve('401k'),
    long_term: buildAdvisorSleeve('long_term'),
  };

  const reviewAccounts = mappable.filter((a) => a.needs_review);
  const mappedAccounts = mappable.filter((a) => a.mapped_role);
  const missingHoldings = [sleeves['401k'], sleeves.long_term].some(
    (s) => !s.account_id || s.holdings_missing
  );
  const mismatch = sleeves['401k'].balance_mismatch || sleeves.long_term.balance_mismatch;
  const stale = sleeves['401k'].stale || sleeves.long_term.stale;
  const mixOffPolicy = [advisorSleeves['401k'], advisorSleeves.long_term].some(
    (s) => s.mix_scored && s.gaps.some((g) => g.outside_band)
  );
  const concentrationHigh = [advisorSleeves['401k'], advisorSleeves.long_term].some(
    (s) => s.concentration.top_pct > 45
  );
  const matchCaptured =
    ytdEmployee == null || ytdMatch == null ? null : ytdEmployee <= 0 ? true : ytdMatch > 0;
  const statementNeeded =
    (!sleeves['401k'].holdings_missing && !kPerf) ||
    (!sleeves.long_term.holdings_missing && !ltPerf) ||
    (Boolean(sleeves['401k'].account_id) && ytdMatch == null);

  const health = scoreHealth({
    mapped401k: Boolean(sleeves['401k'].account_id),
    mappedLongTerm: Boolean(sleeves.long_term.account_id),
    missingHoldings,
    mismatch,
    stale,
    mixOffPolicy,
    concentrationHigh,
    matchCaptured,
  });

  const combinedValue =
    Math.max(0, sleeves['401k'].balance) + Math.max(0, sleeves.long_term.balance);
  const kAnnual = annualizeYtd((ytdEmployee || 0) + (ytdMatch || 0), employee.as_of) || 0;
  const ltAnnual = annualizeYtd(longTermDeposits.amount, longTermDeposits.as_of) || 0;
  const annualContribution = kAnnual + ltAnnual;
  const compounding =
    combinedValue > 0
      ? compoundingSnapshot({
          investedCapital: combinedValue,
          annualContribution,
          currentAge: Number(profile?.current_age || 35),
          targetRetirementAge: Number(profile?.target_retirement_age || 55),
          monthlyBurn: 0,
          swrPct: Number(profile?.safe_withdrawal_rate || 4),
          inflationPct: Number(profile?.expected_inflation_rate || 3),
          nominalReturnPct: 8,
        })
      : null;

  const kTickers = new Set(
    sleeves['401k'].holdings.map((h) => (h.symbol || h.name || '').toUpperCase()).filter(Boolean)
  );
  const overlap = sleeves.long_term.holdings
    .map((h) => (h.symbol || h.name || '').toUpperCase())
    .filter((key) => key && kTickers.has(key));

  const recInputSleeves = (['401k', 'long_term'] as const).map((role) => ({
    ...advisorSleeves[role],
    balance_mismatch: sleeves[role].balance_mismatch,
    stale: sleeves[role].stale,
    cash_high: Boolean(advisorSleeves[role].mix && (advisorSleeves[role].mix?.cash || 0) > policies[role].cash_pct + 5),
  }));

  const recommendations = buildRecommendations({
    reviewCount: reviewAccounts.length,
    sleeves: recInputSleeves,
    overlap: [...new Set(overlap)],
    ytdEmployee,
    ytdMatch,
    remaining401kRoom: remainingRoom,
    matchKnown: ytdMatch != null,
    statementNeeded,
    kReturnPct: advisorSleeves['401k'].roi.available ? advisorSleeves['401k'].roi.roi_pct : null,
    ltDeposits: longTermDeposits.source === 'statement' ? longTermDeposits.amount : null,
  });

  const synopsis = buildSynopsis({
    health: health.status,
    healthReasons: health.reasons,
    sleeves: [advisorSleeves['401k'], advisorSleeves.long_term],
    reviewCount: reviewAccounts.length,
    ytdEmployee,
    ytdMatch,
    employeeSource: employee.source,
    matchSource: match.source,
    longTermDeposits: longTermDeposits.source === 'statement' ? longTermDeposits.amount : null,
    kReturnPct: advisorSleeves['401k'].roi.available ? advisorSleeves['401k'].roi.roi_pct : null,
    kMarketChange: kPerf?.market_change ?? null,
    ltUnrealized: ltPerf?.unrealized_gain ?? null,
    ltReturnPct: advisorSleeves.long_term.roi.available ? advisorSleeves.long_term.roi.roi_pct : null,
    remaining401kRoom: remainingRoom,
    combinedValue,
    compoundingOnPace: null,
  });

  return {
    accounts: mappable,
    review_accounts: reviewAccounts,
    mapped_accounts: mappedAccounts,
    sleeves,
    policies,
    contribution: {
      ytd_employee: ytdEmployee,
      ytd_match: ytdMatch,
      last_pay_date: stub?.pay_date ? String(stub.pay_date) : null,
      remaining_401k_room: remainingRoom,
      irs_401k_limit: irsLimit,
      employee_source: employee.source,
      match_source: match.source,
      employee_as_of: employee.as_of,
      match_as_of: match.as_of,
    },
    advisor: {
      synopsis,
      health,
      combined_value: combinedValue,
      sleeves: advisorSleeves,
      compounding: compounding
        ? {
            ...compounding,
            pace_reason:
              'Forward projection uses the two mapped books, annualized 401(k) employee + match, annualized long-term deposits when the statement has them, and an 8% assumed return. Actual statement returns are shown separately. FIRE target stays on Command Center.',
          }
        : null,
      recommendations,
      statement_refresh_needed: statementNeeded,
    },
    recommendations: recommendations.map((r) => r.text),
  };
}

export async function countInvestmentReviewAccounts(userId: string): Promise<number> {
  const supabase = getServiceSupabase();
  const [{ data: accounts }, { data: roles }] = await Promise.all([
    supabase.from('financial_accounts').select('id, account_name, custom_name, account_type, account_subtype, exclude_from_net_worth, status').eq('user_id', userId),
    supabase.from('lab_account_roles').select('financial_account_id, role').eq('user_id', userId),
  ]);
  const roleByAccount = new Map(
    (roles || []).map((row) => [String(row.financial_account_id), String(row.role)])
  );
  return (accounts || []).filter((a) => {
    if (a.exclude_from_net_worth || (a.status || 'active') === 'paid_off') return false;
    return accountNeedsInvestmentReview(
      {
        id: String(a.id),
        account_name: a.account_name,
        custom_name: a.custom_name,
        account_type: a.account_type,
        account_subtype: a.account_subtype,
      },
      roleByAccount.get(String(a.id))
    );
  }).length;
}
