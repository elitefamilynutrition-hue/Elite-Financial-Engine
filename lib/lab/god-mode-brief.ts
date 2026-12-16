import { GoogleGenAI } from '@google/genai';
import { getLens, OPTIONS_CURRICULUM, type GodModeLensId } from '@/lib/lab/god-mode-principles';
import type { FinnhubNewsItem, FinnhubQuote } from '@/lib/lab/finnhub';
import type { HoldingRow, PolicyWeights } from '@/lib/lab/god-mode-portfolio';

export type GodModeBriefPayload = {
  market_regime: string;
  portfolio_critique: string;
  principle_lesson: string;
  forecasts: {
    symbol: string;
    direction: 'bull' | 'base' | 'bear' | 'volatile';
    horizon: string;
    thesis: string;
    catalysts: string[];
    risks: string[];
    invalidation: string;
    confidence: number;
  }[];
  options_lesson: {
    title: string;
    body: string;
    structure_family: string;
    why_for_thesis: string;
  };
  watchlist: { symbol: string; why: string }[];
  quiz: { prompt: string; good_answer_hint: string };
  engine: 'gemini' | 'heuristic';
};

export async function buildGodModeBrief(input: {
  lensId: GodModeLensId | string;
  focusSymbol?: string | null;
  holdings: HoldingRow[];
  weights: Record<string, number>;
  policy: PolicyWeights;
  gaps: { bucket: string; actual_pct: number; target_pct: number; gap_pct: number }[];
  quotes: FinnhubQuote[];
  news: FinnhubNewsItem[];
  priorForecastHits?: { symbol: string; grade: string; thesis: string }[];
}): Promise<GodModeBriefPayload> {
  const lens = getLens(input.lensId);
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are GOD MODE — a PERSONAL Lab market tutor for one operator (not a broker, not public advice product).
Mission: teach how to read markets using elite investor principles; produce reasoned scenarios the operator will grade later.
Lens: ${lens.id} — ${lens.summary}
Checklist: ${JSON.stringify(lens.checklist)}
Options note: ${lens.options_note}
Focus symbol (optional): ${input.focusSymbol || 'none'}
Holdings (top): ${JSON.stringify(input.holdings.slice(0, 15).map((h) => ({ symbol: h.symbol, value: h.institution_value, type: h.security_type })))}
Allocation weights %: ${JSON.stringify(input.weights)}
Policy: ${JSON.stringify(input.policy)}
Gaps vs policy: ${JSON.stringify(input.gaps)}
Quotes: ${JSON.stringify(input.quotes.slice(0, 16))}
News: ${JSON.stringify(input.news.slice(0, 8).map((n) => ({ headline: n.headline, related: n.related })))}
Prior graded forecasts (learn from mistakes): ${JSON.stringify(input.priorForecastHits || [])}
Rules:
- No trade execution language ("place order"). Use "candidate view" / "structure family".
- Options: Finnhub has NO options chain here — teach structure families + Greeks conceptually only. Never invent specific strikes/expiries as facts.
- Return 2-4 forecasts max with direction bull|base|bear|volatile and confidence 0-1.
- Be concrete: catalysts, risks, invalidation.
Return ONLY JSON matching:
{"market_regime":"","portfolio_critique":"","principle_lesson":"","forecasts":[{"symbol":"SPY","direction":"base","horizon":"30d","thesis":"","catalysts":[],"risks":[],"invalidation":"","confidence":0.5}],"options_lesson":{"title":"","body":"","structure_family":"debit_call_spread|credit_put_spread|long_put|long_call|iron_condor_intuition|none","why_for_thesis":""},"watchlist":[{"symbol":"","why":""}],"quiz":{"prompt":"","good_answer_hint":""}}`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.0-flash',
        contents: prompt,
      });
      const parsed = extractJson(response?.text || '');
      if (parsed) {
        return normalizeBrief(parsed, 'gemini', lens.id);
      }
    } catch {
      // heuristic
    }
  }

  return heuristicBrief(input, lens.id);
}

function heuristicBrief(
  input: {
    holdings: HoldingRow[];
    weights: Record<string, number>;
    gaps: { bucket: string; gap_pct: number }[];
    quotes: FinnhubQuote[];
    news: FinnhubNewsItem[];
    focusSymbol?: string | null;
  },
  lensId: string
): GodModeBriefPayload {
  const spy = input.quotes.find((q) => q.symbol === 'SPY');
  const top = input.holdings.find((h) => h.symbol) || input.holdings[0];
  const focus = (input.focusSymbol || top?.symbol || 'SPY').toUpperCase();
  const eqGap = input.gaps.find((g) => g.bucket === 'equity')?.gap_pct ?? 0;
  const curriculum = OPTIONS_CURRICULUM[0];

  return {
    market_regime:
      spy && spy.percent_change < -1
        ? 'Risk-off tilt in broad equity (SPY soft). Prefer patience and invalidation levels.'
        : spy && spy.percent_change > 1
          ? 'Risk-on tape (SPY firm). Watch for chase risk and crowded narratives.'
          : 'Mixed / quiet tape. Good time to review process over stories.',
    portfolio_critique:
      input.holdings.length === 0
        ? 'No Plaid holdings synced yet. Link brokerage on Balance Sheet and Sync Telemetry, then refresh GOD MODE.'
        : `Book value loaded. Equity weight ~${Number(input.weights.equity || 0).toFixed(0)}% (gap vs policy ${eqGap.toFixed(1)} pp). Top name ${top?.symbol || 'n/a'}.`,
    principle_lesson: `Lens ${lensId}: run the checklist before any conviction. ${curriculum.body}`,
    forecasts: [
      {
        symbol: focus,
        direction: 'base',
        horizon: '30d',
        thesis: `Heuristic base case on ${focus}: respect prevailing trend until invalidated; use news + quote change as context only.`,
        catalysts: input.news.slice(0, 2).map((n) => n.headline).filter(Boolean),
        risks: ['Macro surprise', 'Single-name idiosyncratic gap'],
        invalidation: 'Break of recent swing with expanding volume against the thesis.',
        confidence: 0.4,
      },
    ],
    options_lesson: {
      title: curriculum.title,
      body: curriculum.body,
      structure_family: 'debit_call_spread',
      why_for_thesis:
        'If you later want upside with capped loss while IV is elevated, a debit call spread is the teaching default — pick strikes in your broker after homework (no chain API in Lab).',
    },
    watchlist: [
      { symbol: 'SPY', why: 'Regime proxy' },
      { symbol: 'TLT', why: 'Rates / duration ballast signal' },
      { symbol: focus, why: 'Focus name' },
    ],
    quiz: {
      prompt: `Under the ${lensId} lens, what single metric would falsify a bullish view on ${focus} within 30 days?`,
      good_answer_hint: 'Name a price level, fundamental print, or vol regime shift — not a vibe.',
    },
    engine: 'heuristic',
  };
}

function normalizeBrief(
  raw: Record<string, unknown>,
  engine: 'gemini' | 'heuristic',
  _lensId: string
): GodModeBriefPayload {
  const forecastsRaw = Array.isArray(raw.forecasts) ? raw.forecasts : [];
  const forecasts = forecastsRaw.slice(0, 4).map((f) => {
    const row = f as Record<string, unknown>;
    const direction = String(row.direction || 'base');
    return {
      symbol: String(row.symbol || 'SPY').toUpperCase(),
      direction: (['bull', 'base', 'bear', 'volatile'].includes(direction)
        ? direction
        : 'base') as GodModeBriefPayload['forecasts'][0]['direction'],
      horizon: String(row.horizon || '30d'),
      thesis: String(row.thesis || ''),
      catalysts: Array.isArray(row.catalysts) ? row.catalysts.map(String) : [],
      risks: Array.isArray(row.risks) ? row.risks.map(String) : [],
      invalidation: String(row.invalidation || ''),
      confidence: Math.min(1, Math.max(0, Number(row.confidence ?? 0.5))),
    };
  });

  const opt = (raw.options_lesson || {}) as Record<string, unknown>;
  const quiz = (raw.quiz || {}) as Record<string, unknown>;
  const watch = Array.isArray(raw.watchlist) ? raw.watchlist : [];

  return {
    market_regime: String(raw.market_regime || ''),
    portfolio_critique: String(raw.portfolio_critique || ''),
    principle_lesson: String(raw.principle_lesson || ''),
    forecasts,
    options_lesson: {
      title: String(opt.title || OPTIONS_CURRICULUM[0].title),
      body: String(opt.body || OPTIONS_CURRICULUM[0].body),
      structure_family: String(opt.structure_family || 'none'),
      why_for_thesis: String(opt.why_for_thesis || ''),
    },
    watchlist: watch.slice(0, 8).map((w) => {
      const row = w as Record<string, unknown>;
      return { symbol: String(row.symbol || '').toUpperCase(), why: String(row.why || '') };
    }),
    quiz: {
      prompt: String(quiz.prompt || ''),
      good_answer_hint: String(quiz.good_answer_hint || ''),
    },
    engine,
  };
}

function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '');
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}
