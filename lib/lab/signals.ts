import { getServiceSupabase } from '@/lib/supabase-admin';

export type LabSignal = {
  source: 'form4' | 'news' | 'manual' | 'seed';
  symbol?: string | null;
  headline: string;
  url?: string | null;
};

/** Seed educational signals (not live SEC). Optional DB rows + light RSS. */
export async function collectLabSignals(userId: string): Promise<LabSignal[]> {
  const supabase = getServiceSupabase();
  const { data: rows } = await supabase
    .from('lab_signal_inputs')
    .select('source, symbol, headline, url')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);

  const fromDb: LabSignal[] = (rows || []).map((r) => ({
    source: r.source as LabSignal['source'],
    symbol: r.symbol,
    headline: r.headline,
    url: r.url,
  }));

  const seeds: LabSignal[] = [
    {
      source: 'seed',
      symbol: 'SPY',
      headline: 'Seed: broad-market ETF liquidity proxy (educational — not a Form 4).',
      url: 'https://www.sec.gov/edgar',
    },
    {
      source: 'seed',
      symbol: 'BND',
      headline: 'Seed: ballast sleeve for paper portfolios under $100 (educational).',
    },
  ];

  const news: LabSignal[] = [];
  if ((process.env.ENABLE_LAB_NEWS_RSS || '').trim().toLowerCase() === 'true') {
    try {
      const rss = await fetch(
        'https://news.google.com/rss/search?q=SPY+OR+VTI+ETF+when:1d&hl=en-US&gl=US&ceid=US:en',
        { headers: { 'User-Agent': 'EliteCapitalEngine-Lab/1.0' }, next: { revalidate: 300 } }
      );
      if (rss.ok) {
        const xml = await rss.text();
        const titles = [...xml.matchAll(/<title><!\[CDATA\[(.*?)\]\]><\/title>/g)]
          .slice(1, 4)
          .map((m) => m[1]);
        for (const t of titles) {
          news.push({ source: 'news', symbol: 'SPY', headline: t });
        }
      }
    } catch {
      // RSS optional
    }
  }

  return [...fromDb, ...news, ...seeds].slice(0, 25);
}
