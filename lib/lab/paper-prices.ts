/**
 * Paper fill marks. Prefer optional FINNHUB_API_KEY; else static reference book.
 * Never used for live broker orders.
 */

const REFERENCE: Record<string, number> = {
  SPY: 580,
  QQQ: 505,
  VTI: 290,
  VOO: 530,
  BND: 73,
  TLT: 88,
  GLD: 245,
  IBIT: 55,
  SCHD: 28,
  VXUS: 65,
  AAPL: 230,
  MSFT: 430,
  GOOGL: 175,
  AMZN: 200,
  NVDA: 135,
  META: 580,
  BRK_B: 450,
  'BRK.B': 450,
};

export function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export async function getPaperPrice(symbol: string): Promise<{ price: number; source: string }> {
  const sym = normalizeSymbol(symbol);
  const key = process.env.FINNHUB_API_KEY?.trim();

  if (key) {
    try {
      const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${key}`;
      const res = await fetch(url, { next: { revalidate: 60 } });
      if (res.ok) {
        const data = (await res.json()) as { c?: number };
        if (typeof data.c === 'number' && data.c > 0) {
          return { price: round4(data.c), source: 'finnhub' };
        }
      }
    } catch {
      // fall through
    }
  }

  const ref = REFERENCE[sym] ?? REFERENCE[sym.replace('.', '_')];
  if (ref) return { price: round4(ref), source: 'reference_book' };

  // Deterministic placeholder so unknown symbols still paper-trade in Lab.
  let hash = 0;
  for (let i = 0; i < sym.length; i++) hash = (hash * 31 + sym.charCodeAt(i)) >>> 0;
  const price = 20 + (hash % 200);
  return { price: round4(price), source: 'synthetic' };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
