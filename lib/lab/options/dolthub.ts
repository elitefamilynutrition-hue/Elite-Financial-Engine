import {
  OPTIONS_DOLTHUB_ATTEMPTS,
  OPTIONS_DOLTHUB_TIMEOUT_MS,
  OPTIONS_UNSUPPORTED,
} from '@/lib/lab/options/config';
import type { OptionQuote } from '@/lib/lab/options/spreads';

const DOLTHUB_SQL =
  'https://www.dolthub.com/api/v1alpha1/post-no-preference/options/master';

type DoltResponse = {
  query_execution_status?: string;
  query_execution_message?: string;
  rows?: Record<string, unknown>[];
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function parseOptionChainRows(rows: Record<string, unknown>[]): OptionQuote[] {
  return rows
    .map((row) => {
      const expiration = String(row.expiration || row.expiration_date || '').slice(0, 10);
      const strike = asNumber(row.strike);
      const bid = asNumber(row.bid);
      const ask = asNumber(row.ask);
      if (!expiration || strike == null || bid == null || ask == null) return null;
      return {
        expiration,
        strike,
        call_put: String(row.call_put || row.option_type || ''),
        bid,
        ask,
        vol: asNumber(row.vol ?? row.implied_volatility ?? row.iv),
        delta: asNumber(row.delta),
        gamma: asNumber(row.gamma),
        theta: asNumber(row.theta),
        vega: asNumber(row.vega),
      } satisfies OptionQuote;
    })
    .filter((row): row is OptionQuote => Boolean(row));
}

export async function fetchDoltHubChain(
  symbol: string,
  date: string
): Promise<{ quotes: OptionQuote[]; attempts: number; error: string | null }> {
  if ((OPTIONS_UNSUPPORTED as readonly string[]).includes(symbol.toUpperCase())) {
    return { quotes: [], attempts: 0, error: 'unsupported_symbol' };
  }

  const sql = `SELECT date, act_symbol, expiration, strike, call_put, bid, ask, vol, delta, gamma, theta, vega, rho FROM option_chain WHERE act_symbol='${symbol.toUpperCase()}' AND date='${date}'`;
  const url = `${DOLTHUB_SQL}?q=${encodeURIComponent(sql)}`;
  let lastError: string | null = null;

  for (let attempt = 1; attempt <= OPTIONS_DOLTHUB_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OPTIONS_DOLTHUB_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      const json = (await res.json()) as DoltResponse;
      if (!res.ok || json.query_execution_status === 'Error') {
        lastError = json.query_execution_message || `DoltHub HTTP ${res.status}`;
      } else {
        return {
          quotes: parseOptionChainRows(json.rows || []),
          attempts: attempt,
          error: null,
        };
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'DoltHub fetch failed';
    } finally {
      clearTimeout(timer);
    }
    const backoff = Math.min(20_000, 3000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 400);
    await sleep(backoff);
  }

  return { quotes: [], attempts: OPTIONS_DOLTHUB_ATTEMPTS, error: lastError };
}

export function classifySnapshot(input: {
  symbol: string;
  targetDate: string;
  quotes: OptionQuote[];
  error: string | null;
}): 'current' | 'stale' | 'missing' | 'future' | 'unsupported' {
  if ((OPTIONS_UNSUPPORTED as readonly string[]).includes(input.symbol.toUpperCase())) {
    return 'unsupported';
  }
  if (input.error === 'unsupported_symbol') return 'unsupported';
  if (input.quotes.length > 0) return 'current';
  return 'missing';
}
