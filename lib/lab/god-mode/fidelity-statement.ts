import { normalizeStatementDraft, type StatementDraft } from '@/lib/lab/god-mode/statement';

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

function isoDate(month: string, day: string, year: string): string | null {
  const mm = MONTHS[month.toLowerCase()];
  if (!mm) return null;
  return `${year}-${mm}-${day.padStart(2, '0')}`;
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
    });
  }
  if (holdings.length === 0) return null;
  const plan = text.match(/([A-Za-z0-9 .'-]+401\s*\(?k\)?\s*Plan)/i);
  return normalizeStatementDraft({
    account_label: plan?.[1] || '401(k)',
    as_of: periodEnd401k(text),
    holdings,
    notes: 'Parsed from the Fidelity NetBenefits statement. Confirm every row before save.',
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

function parseBrokerageHoldings(account: BrokerageAccount, asOf: string | null): StatementDraft | null {
  const block = holdingsSlice(account.text).replace(/\s+/g, ' ');
  const holdings: {
    symbol: string | null;
    name: string;
    quantity: number;
    price: number;
    market_value: number;
  }[] = [];

  const tickerRe =
    /(?:([A-Z][A-Z0-9 /&.'()-]{1,90}?)\s*)?\(([A-Z]{2,6})\)(?:(?!\([A-Z]{2,6}\)).){0,80}?\$?([\d,]+\.\d+)\s+([\d,.]+)\s+\$?([\d,.]+)\s+\$?(-?[\d,]+\.\d{2})/g;
  let match: RegExpExecArray | null;
  while ((match = tickerRe.exec(block))) {
    const name = (match[1] || match[2])
      .replace(/\s+/g, ' ')
      .replace(/^.*?\b(?:holdings|ETPs|Stock)\s+/i, '')
      .trim();
    if (/^total\b/i.test(name) || name.length < 2) continue;
    const market_value = parseMoney(match[6]);
    if (!(market_value > 0)) continue;
    holdings.push({
      symbol: match[2].toUpperCase(),
      name,
      quantity: parseMoney(match[4]),
      price: parseMoney(match[5]),
      market_value,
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
    });
  }

  if (holdings.length === 0) return null;
  return normalizeStatementDraft({
    account_label: `Fidelity ${account.accountNumber}`,
    as_of: asOf,
    holdings,
    notes: `Parsed holdings for Fidelity account ${account.accountNumber} only. Stock-plan / RSU lines are excluded.`,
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
    return parseBrokerageHoldings(picked, periodEndBrokerage(cleaned));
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
