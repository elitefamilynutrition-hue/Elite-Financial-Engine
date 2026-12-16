/**
 * Finnhub-only market data for Lab GOD MODE.
 * No paid options-chain vendor — quotes/news/profile only.
 */

import { normalizeSymbol } from '@/lib/lab/paper-prices';

export type FinnhubQuote = {
  symbol: string;
  price: number;
  change: number;
  percent_change: number;
  high: number;
  low: number;
  open: number;
  prev_close: number;
  source: 'finnhub' | 'unavailable';
};

export type FinnhubNewsItem = {
  id: number;
  headline: string;
  summary: string;
  source: string;
  url: string;
  datetime: number;
  related: string;
};

function apiKey(): string | null {
  return process.env.FINNHUB_API_KEY?.trim() || null;
}

async function finnhubGet<T>(path: string): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  try {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`https://finnhub.io/api/v1${path}${sep}token=${key}`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getFinnhubQuote(symbol: string): Promise<FinnhubQuote> {
  const sym = normalizeSymbol(symbol);
  const data = await finnhubGet<{
    c?: number;
    d?: number;
    dp?: number;
    h?: number;
    l?: number;
    o?: number;
    pc?: number;
  }>(`/quote?symbol=${encodeURIComponent(sym)}`);

  if (data && typeof data.c === 'number' && data.c > 0) {
    return {
      symbol: sym,
      price: round4(data.c),
      change: Number(data.d || 0),
      percent_change: Number(data.dp || 0),
      high: Number(data.h || 0),
      low: Number(data.l || 0),
      open: Number(data.o || 0),
      prev_close: Number(data.pc || 0),
      source: 'finnhub',
    };
  }

  return {
    symbol: sym,
    price: 0,
    change: 0,
    percent_change: 0,
    high: 0,
    low: 0,
    open: 0,
    prev_close: 0,
    source: 'unavailable',
  };
}

export async function getFinnhubQuotes(symbols: string[]): Promise<FinnhubQuote[]> {
  const unique = [...new Set(symbols.map(normalizeSymbol).filter(Boolean))].slice(0, 24);
  const out: FinnhubQuote[] = [];
  for (const sym of unique) {
    out.push(await getFinnhubQuote(sym));
  }
  return out;
}

export async function getFinnhubNews(symbol?: string, limit = 8): Promise<FinnhubNewsItem[]> {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 60 * 60 * 24 * 5;
  const path = symbol
    ? `/company-news?symbol=${encodeURIComponent(normalizeSymbol(symbol))}&from=${iso(from)}&to=${iso(to)}`
    : `/news?category=general`;

  const data = await finnhubGet<FinnhubNewsItem[]>(path);
  if (!Array.isArray(data)) return [];
  return data.slice(0, limit).map((n) => ({
    id: Number(n.id || 0),
    headline: String(n.headline || ''),
    summary: String(n.summary || ''),
    source: String(n.source || ''),
    url: String(n.url || ''),
    datetime: Number(n.datetime || 0),
    related: String(n.related || symbol || ''),
  }));
}

export function marketSnapshotSymbols(): string[] {
  return ['SPY', 'QQQ', 'IWM', 'TLT', 'GLD', 'UUP'];
}

function iso(unix: number): string {
  return new Date(unix * 1000).toISOString().slice(0, 10);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
