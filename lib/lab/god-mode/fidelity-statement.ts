import {
  emptyPerformance,
  normalizeStatementDraft,
  type StatementDraft,
  type StatementPerformance,
} from '@/lib/lab/god-mode/statement';

export type StatementHint = {
  role: '401k' | 'long_term' | null;
  balance: number | null;
  accountName?: string | null;
};

const MONTHS: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

function parseMoney(value: string): number {
  const n = Number(String(value).replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function optionalPrinted(value: string | undefined): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-' || /^n\/?a$/i.test(trimmed)) return null;
  const n = parseMoney(trimmed);
  return Number.isFinite(n) ? n : null;
}

function isoDate(month: string, day: string, year: string): string | null {
  const mm = MONTHS[month.toLowerCase()];
  if (!mm) return null;
  return `${year}-${mm}-${day.padStart(2, '0')}`;
}

function firstMoney(text: string, label: string): number | null {
  const match = text.match(new RegExp(`${label}\\s+\\$?(-?[\\d,]+\\.\\d{2})`, 'i'));
  return match ? parseMoney(match[1]) : null;
}

function periodAndYtd(text: string, label: string): { period: number | null; ytd: number | null } {
  const match = text.match(
    new RegExp(`${label}\\s+(-|\\$?-?[\\d,]+\\.\\d{2})\\s+(-|\\$?-?[\\d,]+\\.\\d{2})`, 'i')
  );
  if (!match) return { period: firstMoney(text, label), ytd: null };
  return { period: optionalPrinted(match[1]), ytd: optionalPrinted(match[2]) };
}

function looksLike401k(text: string): boolean {
  return /401\s*\(?k\)?/i.test(text) && /NetBenefits|Retirement Savings Statement|Market Value of Your Account/i.test(text);
}

function looksLikeBrokerage(text: string): boolean {
  return /INVESTMENT REPORT/i.test(text) && /Account #\s*[A-Z0-9-]+/i.test(text);
}

function periodEnd401k(text: string): string | null {
  const match = text.match(/Statement Period:\s*\d{2}\/\d{2}\/\d{4}\s+to\s+(\d{2})\/(\d{2})\/(\d{4})/i);
  if (!match) return null;
  return `${match[3]}-${match[1]}-${match[2]}`;
}

function periodEndBrokerage(text: string): string | null {
  const match = text.match(
    /([A-Za-z]+)\s+\d{1,2},\s+\d{4}\s+-\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})/
  );
  if (!match) return null;
  return isoDate(match[2], match[3], match[4]);
}

function periodLabel401k(text: string): string | null {
  const match = text.match(/Statement Period:\s*(\d{2}\/\d{2}\/\d{4}\s+to\s+\d{2}\/\d{2}\/\d{4})/i);
  return match ? match[1] : null;
}

function periodLabelBrokerage(text: string): string | null {
  const match = text.match(/([A-Za-z]+\s+\d{1,2},\s+\d{4}\s+-\s+[A-Za-z]+\s+\d{1,2},\s+\d{4})/);
  return match ? match[1] : null;
}

function parse401kPerformance(text: string): StatementPerformance {
  const perf = emptyPerformance();
  perf.period_label = periodLabel401k(text);
  perf.beginning_value = firstMoney(text, 'Beginning Balance');
  perf.ending_value = firstMoney(text, 'Ending Balance');
  perf.employee_contributions = firstMoney(text, 'Employee Contributions');
  perf.employer_contributions =
    firstMoney(text, 'Employer Contributions') ?? firstMoney(text, 'Company\\s+Match');
  perf.market_change = firstMoney(text, 'Change in Market Value');
  perf.market_change_ytd = perf.market_change;
  perf.vested_balance = firstMoney(text, 'Vested Balance');
  perf.dividends = firstMoney(text, 'Dividends & Interest');
  const ret = text.match(/Your Personal Rate of Return[\s\S]{0,80}?This Period\s+(-?[\d.]+)\s*%/i);
  if (ret) perf.personal_return_pct = Number(ret[1]);
  if (perf.employee_contributions != null || perf.employer_contributions != null) {
    perf.deposits_ytd = (perf.employee_contributions || 0) + (perf.employer_contributions || 0);
    perf.deposits = perf.deposits_ytd;
  }
  return perf;
}

function parse401kHoldings(text: string): StatementDraft | null {
  const start = text.search(/Market Value of Your Account/i);
  const end = text.search(/Account Totals/i);
  if (start < 0 || end < 0 || end <= start) return null;
  const block = text.slice(start, end).replace(/\s+/g, ' ');
  const rowRe =
    /([A-Za-z][A-Za-z0-9 /&.'-]{1,80}?)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)/g;
  const holdings = [];
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(block))) {
    let name = match[1].replace(/\s+/g, ' ').trim();
    name = name.replace(
      /^(?:.*?\b(?:Stock|Bond|Income|International|Small Cap|Large Cap|CORE INVESTMENTS|of \d{2}\/\d{2}\/\d{4})\s+)+/i,
      ''
    ).trim();
    if (
      !name ||
      /^(stock|bond|income|international|small cap|large cap|core investments|investment)$/i.test(name)
    ) {
      continue;
    }
    const quantity = parseMoney(match[3]);
    const price = parseMoney(match[5]);
    const market_value = parseMoney(match[7]);
    if (!(market_value > 0) || quantity === 0) continue;
    holdings.push({
      symbol: null,
      name,
      quantity,
      price,
      market_value,
      cost_basis: null,
    });
  }
  if (holdings.length === 0) return null;
  const plan = text.match(/([A-Za-z0-9 .'-]+401\s*\(?k\)?\s*Plan)/i);
  const performance = parse401kPerformance(text);
  return normalizeStatementDraft({
    account_label: plan?.[1] || '401(k)',
    as_of: periodEnd401k(text),
    holdings,
    notes: 'Parsed from the Fidelity NetBenefits statement. Confirm every row before save.',
    performance,
  });
}

type BrokerageAccount = {
  accountNumber: string;
  accountValue: number;
  text: string;
};

function brokerageAccounts(text: string): BrokerageAccount[] {
  const parts = text.split(/Account #\s+/i).slice(1);
  const byNumber = new Map<string, BrokerageAccount>();
  for (const part of parts) {
    const accountNumber = (part.match(/^([A-Z0-9-]+)/i) || [])[1];
    if (!accountNumber) continue;
    const existing = byNumber.get(accountNumber) || {
      accountNumber,
      accountValue: 0,
      text: '',
    };
    existing.text += `\n${part}`;
    const valueMatch = part.match(/Account Value:\s*\$?([\d,]+\.\d{2})/i);
    if (valueMatch) existing.accountValue = parseMoney(valueMatch[1]);
    byNumber.set(accountNumber, existing);
  }
  return [...byNumber.values()].filter((row) => row.accountValue > 0 || /Holdings/i.test(row.text));
}

function pickBrokerageAccount(
  accounts: BrokerageAccount[],
  hint: StatementHint
): BrokerageAccount | null {
  if (accounts.length === 0) return null;
  if (hint.balance != null && hint.balance > 0) {
    return [...accounts].sort(
      (a, b) => Math.abs(a.accountValue - hint.balance!) - Math.abs(b.accountValue - hint.balance!)
    )[0];
  }
  return [...accounts].sort((a, b) => b.accountValue - a.accountValue)[0];
}

function holdingsSlice(accountText: string): string {
  const start = accountText.search(/\nHoldings\n/i);
  if (start < 0) return accountText;
  const rest = accountText.slice(start);
  const end = rest.search(/\n(?:Activity|Stock Plans|Account #\s)/i);
  return end > 0 ? rest.slice(0, end) : rest;
}

function parseBrokeragePerformance(account: BrokerageAccount, fullText: string): StatementPerformance {
  const perf = emptyPerformance();
  const block = account.text;
  perf.period_label = periodLabelBrokerage(fullText);
  const beginning = periodAndYtd(block, 'Beginning Account Value');
  perf.beginning_value = beginning.period ?? beginning.ytd;
  const deposits = periodAndYtd(block, 'Deposits');
  const additions = periodAndYtd(block, 'Additions');
  perf.deposits = deposits.period ?? additions.period;
  perf.deposits_ytd = deposits.ytd ?? additions.ytd ?? perf.deposits;
  const change = periodAndYtd(block, 'Change in Investment Value \\*?');
  perf.market_change = change.period;
  perf.market_change_ytd = change.ytd ?? change.period;
  const ending = periodAndYtd(block, 'Ending Account Value');
  perf.ending_value = ending.period ?? account.accountValue ?? null;
  const dividends = periodAndYtd(block, 'Dividends');
  perf.dividends = dividends.ytd ?? dividends.period;
  const totals = block.match(
    /Total Holdings\s+\$?([\d,]+\.\d{2})\s+\$?([\d,]+\.\d{2})\s+\$?(-?[\d,]+\.\d{2})/i
  );
  if (totals) {
    perf.cost_basis = parseMoney(totals[2]);
    perf.unrealized_gain = parseMoney(totals[3]);
  }
  if (perf.cost_basis != null && perf.cost_basis > 0 && perf.ending_value != null) {
    perf.personal_return_pct = ((perf.ending_value - perf.cost_basis) / perf.cost_basis) * 100;
  }
  return perf;
}

function parseBrokerageHoldings(
  account: BrokerageAccount,
  asOf: string | null,
  fullText: string
): StatementDraft | null {
  const block = holdingsSlice(account.text).replace(/\s+/g, ' ');
  const holdings: {
    symbol: string | null;
    name: string;
    quantity: number;
    price: number;
    market_value: number;
    cost_basis: number | null;
  }[] = [];

  const tickerRe =
    /(?:([A-Z][A-Z0-9 /&.'()-]{1,90}?)\s*)?\(([A-Z]{2,6})\)(?:(?!\([A-Z]{2,6}\)).){0,80}?\$?([\d,]+\.\d+)\s+([\d,.]+)\s+\$?([\d,.]+)\s+\$?(-?[\d,]+\.\d{2})(?:\s+\$?(-?[\d,]+\.\d{2}|not applicable))?/g;
  let match: RegExpExecArray | null;
  while ((match = tickerRe.exec(block))) {
    const name = (match[1] || match[2])
      .replace(/\s+/g, ' ')
      .replace(/^.*?\b(?:holdings|ETPs|Stock)\s+/i, '')
      .trim();
    if (/^total\b/i.test(name) || name.length < 2) continue;
    const market_value = parseMoney(match[6]);
    if (!(market_value > 0)) continue;
    const printedCost = optionalPrinted(match[7]);
    const cashLike = /spaxx|fdrxx|money market|cash/i.test(`${match[2]} ${name}`);
    holdings.push({
      symbol: match[2].toUpperCase(),
      name,
      quantity: parseMoney(match[4]),
      price: parseMoney(match[5]),
      market_value,
      cost_basis: cashLike ? market_value : printedCost,
    });
  }

  const cashRe = /\bCASH\s+\$?([\d,]+\.\d+)\s+([\d.]+)\s+\$?([\d.]+)\s+\$?([\d,]+\.\d{2})/g;
  while ((match = cashRe.exec(block))) {
    const market_value = parseMoney(match[4]);
    if (!(market_value > 0)) continue;
    holdings.push({
      symbol: null,
      name: 'Cash',
      quantity: parseMoney(match[2]),
      price: parseMoney(match[3]),
      market_value,
      cost_basis: market_value,
    });
  }

  if (holdings.length === 0) return null;
  const performance = parseBrokeragePerformance(account, fullText);
  const costSum = holdings.reduce((sum, row) => sum + (row.cost_basis && row.cost_basis > 0 ? row.cost_basis : 0), 0);
  if (performance.cost_basis == null && costSum > 0) performance.cost_basis = Math.round(costSum * 100) / 100;
  if (performance.unrealized_gain == null && performance.cost_basis != null && performance.ending_value != null) {
    performance.unrealized_gain = Math.round((performance.ending_value - performance.cost_basis) * 100) / 100;
  }
  return normalizeStatementDraft({
    account_label: `Fidelity ${account.accountNumber}`,
    as_of: asOf,
    holdings,
    notes: `Parsed holdings for Fidelity account ${account.accountNumber} only. Stock-plan / RSU lines are excluded.`,
    performance,
  });
}

export function parseFidelityStatementText(
  text: string,
  hint: StatementHint = { role: null, balance: null }
): StatementDraft | null {
  const cleaned = String(text || '').replace(/\u00a0/g, ' ');
  if (!cleaned) return null;

  if (hint.role === '401k' || (!hint.role && looksLike401k(cleaned))) {
    const parsed = parse401kHoldings(cleaned);
    if (parsed) return parsed;
  }

  if (hint.role !== '401k' && looksLikeBrokerage(cleaned)) {
    const picked = pickBrokerageAccount(brokerageAccounts(cleaned), hint);
    if (!picked) return null;
    return parseBrokerageHoldings(picked, periodEndBrokerage(cleaned), cleaned);
  }

  if (looksLike401k(cleaned)) return parse401kHoldings(cleaned);
  return null;
}

export function statementMismatchWarning(
  draft: StatementDraft,
  balance: number | null
): string | null {
  if (balance == null || !(balance > 0) || !(draft.holdings_sum > 0)) return null;
  const gap = Math.abs(draft.holdings_sum - balance) / balance;
  if (gap <= 0.08) return null;
  return `Extracted holdings add to $${draft.holdings_sum.toLocaleString('en-US', { maximumFractionDigits: 0 })} vs a mapped balance of $${balance.toLocaleString('en-US', { maximumFractionDigits: 0 })}. Review the rows before confirm.`;
}
