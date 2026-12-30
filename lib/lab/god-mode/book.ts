import { getServiceSupabase } from '@/lib/supabase-admin';
import { guessGodModeRole, type GodModeRole } from '@/lib/lab/god-mode/account-roles';
import { statementBalanceMismatch } from '@/lib/lab/god-mode/statement';

export type GodModeHolding = {
  id: string;
  symbol: string | null;
  name: string | null;
  quantity: number;
  market_value: number;
  price: number | null;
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
};

function bucketFor(symbol: string | null, name: string | null): 'equity' | 'bonds' | 'cash' | 'other' {
  const blob = `${symbol || ''} ${name || ''}`.toLowerCase();
  if (/bnd|agg|tlt|ief|bond|fixed/.test(blob)) return 'bonds';
  if (/spaxx|fdrxx|cash|money market|stable/.test(blob)) return 'cash';
  if (symbol || name) return 'equity';
  return 'other';
}

export function sleeveWeights(holdings: GodModeHolding[]): Record<string, number> {
  const by = { equity: 0, bonds: 0, cash: 0, other: 0 };
  let total = 0;
  for (const h of holdings) {
    const v = Math.max(0, h.market_value);
    total += v;
    by[bucketFor(h.symbol, h.name)] += v;
  }
  return {
    equity: total > 0 ? (by.equity / total) * 100 : 0,
    bonds: total > 0 ? (by.bonds / total) * 100 : 0,
    cash: total > 0 ? (by.cash / total) * 100 : 0,
    other: total > 0 ? (by.other / total) * 100 : 0,
  };
}

export async function loadGodModeDesk(userId: string): Promise<{
  accounts: MappableAccount[];
  sleeves: { '401k': GodModeSleeve; long_term: GodModeSleeve };
  contribution: {
    ytd_employee: number | null;
    ytd_match: number | null;
    last_pay_date: string | null;
  };
  recommendations: string[];
}> {
  const supabase = getServiceSupabase();
  const [{ data: accounts }, { data: roles }, { data: plaidHoldings }, { data: statementHoldings }, { data: stub }] =
    await Promise.all([
      supabase.from('financial_accounts').select('*').eq('user_id', userId),
      supabase.from('lab_account_roles').select('financial_account_id, role').eq('user_id', userId),
      supabase
        .from('investment_holdings')
        .select('id, symbol, name, quantity, institution_value, institution_price, account_id, synced_at')
        .eq('user_id', userId),
      supabase
        .from('lab_statement_holdings')
        .select('id, financial_account_id, symbol, name, quantity, price, market_value, as_of')
        .eq('user_id', userId),
      supabase
        .from('paystub_records')
        .select('pay_date, ytd_employee_deferrals, ytd_employer_match, pre_tax_401k, post_tax_roth_401k')
        .eq('user_id', userId)
        .order('pay_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  const roleByAccount = new Map(
    (roles || []).map((row) => [String(row.financial_account_id), row.role as GodModeRole])
  );

  const liveAccounts = (accounts || []).filter(
    (a) => !a.exclude_from_net_worth && (a.status || 'active') !== 'paid_off'
  );

  const mappable: MappableAccount[] = liveAccounts.map((a) => ({
    id: String(a.id),
    account_name: String(a.account_name || ''),
    custom_name: (a.custom_name as string | null) || null,
    account_type: String(a.account_type || ''),
    account_subtype: (a.account_subtype as string | null) || null,
    current_balance: Number(a.current_balance || 0),
    suggested_role: guessGodModeRole({
      id: String(a.id),
      account_name: a.account_name,
      custom_name: a.custom_name,
      account_type: a.account_type,
      account_subtype: a.account_subtype,
    }),
    mapped_role: roleByAccount.get(String(a.id)) || null,
  }));

  const pickAccount = (role: '401k' | 'long_term') => {
    const mapped = mappable.find((a) => a.mapped_role === role);
    if (mapped) return mapped;
    return mappable.find((a) => !a.mapped_role && a.suggested_role === role) || null;
  };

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
    if (plaidRows.length > 0) {
      source = 'plaid';
      holdings = plaidRows.map((h) => ({
        id: String(h.id),
        symbol: (h.symbol as string | null) || null,
        name: (h.name as string | null) || null,
        quantity: Number(h.quantity || 0),
        market_value: Number(h.institution_value || 0),
        price: h.institution_price == null ? null : Number(h.institution_price),
        source: 'plaid',
        as_of: h.synced_at ? String(h.synced_at).slice(0, 10) : null,
      }));
    } else if (statementRows.length > 0) {
      source = 'statement';
      holdings = statementRows.map((h) => ({
        id: String(h.id),
        symbol: (h.symbol as string | null) || null,
        name: (h.name as string | null) || null,
        quantity: Number(h.quantity || 0),
        market_value: Number(h.market_value || 0),
        price: h.price == null ? null : Number(h.price),
        source: 'statement',
        as_of: (h.as_of as string | null) || null,
      }));
    }

    const holdings_sum = holdings.reduce((s, h) => s + Math.max(0, h.market_value), 0);
    const holdings_missing = holdings.length === 0 && account.current_balance > 0;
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
      as_of: holdings[0]?.as_of || null,
    };
  };

  const sleeves = {
    '401k': buildSleeve('401k'),
    long_term: buildSleeve('long_term'),
  };

  const ytdEmployee =
    stub?.ytd_employee_deferrals != null ? Number(stub.ytd_employee_deferrals) : null;
  const ytdMatch = stub?.ytd_employer_match != null ? Number(stub.ytd_employer_match) : null;

  const recommendations: string[] = [];
  for (const sleeve of [sleeves['401k'], sleeves.long_term]) {
    const label = sleeve.role === '401k' ? '401(k)' : 'Fidelity long-term';
    if (!sleeve.account_id) {
      recommendations.push(
        `Map a linked account to ${label}. God Mode will not invent a second book.`
      );
      continue;
    }
    if (sleeve.holdings_missing) {
      recommendations.push(
        `${label} shows a $${sleeve.balance.toLocaleString('en-US', { maximumFractionDigits: 0 })} balance and no funds. Connect Plaid Investments, or upload the latest statement. God Mode will not invent a fund mix.`
      );
      continue;
    }
    if (sleeve.balance_mismatch) {
      recommendations.push(
        `${label} holdings add to $${sleeve.holdings_sum.toLocaleString('en-US', { maximumFractionDigits: 0 })} vs a $${sleeve.balance.toLocaleString('en-US', { maximumFractionDigits: 0 })} balance. Treat the book as incomplete until the statement or Plaid sync matches.`
      );
    }
    const weights = sleeveWeights(sleeve.holdings);
    if (weights.cash > 15) {
      recommendations.push(
        `${label} has about ${weights.cash.toFixed(0)}% in cash or stable value. Confirm that is intentional runway, not idle cash.`
      );
    }
    const top = [...sleeve.holdings].sort((a, b) => b.market_value - a.market_value)[0];
    if (top && sleeve.holdings_sum > 0 && top.market_value / sleeve.holdings_sum > 0.45) {
      recommendations.push(
        `${label} is concentrated in ${top.symbol || top.name || 'one fund'} (${((top.market_value / sleeve.holdings_sum) * 100).toFixed(0)}%). Review whether that matches the written policy for this account.`
      );
    }
  }

  const kTickers = new Set(
    sleeves['401k'].holdings.map((h) => (h.symbol || h.name || '').toUpperCase()).filter(Boolean)
  );
  const overlap = sleeves.long_term.holdings.filter((h) =>
    kTickers.has((h.symbol || h.name || '').toUpperCase())
  );
  if (overlap.length > 0) {
    recommendations.push(
      `Overlap: ${overlap
        .slice(0, 4)
        .map((h) => h.symbol || h.name)
        .join(', ')} appear in both the 401(k) and long-term books. Check combined exposure before adding more.`
    );
  }

  if (ytdEmployee != null) {
    recommendations.push(
      `Latest paystub YTD employee 401(k) deferrals: $${ytdEmployee.toLocaleString('en-US', { maximumFractionDigits: 0 })}${
        ytdMatch != null
          ? `; employer match YTD $${ytdMatch.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
          : ''
      }. Keep capturing the match before adding taxable long-term risk.`
    );
  }

  recommendations.push(
    'God Mode is advisory only. It does not place trades, move 401(k) money, or run the options playground.'
  );

  return {
    accounts: mappable,
    sleeves,
    contribution: {
      ytd_employee: ytdEmployee,
      ytd_match: ytdMatch,
      last_pay_date: stub?.pay_date ? String(stub.pay_date) : null,
    },
    recommendations,
  };
}
