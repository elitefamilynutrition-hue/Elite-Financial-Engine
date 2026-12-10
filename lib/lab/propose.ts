import { GoogleGenAI } from '@google/genai';
import type { LabSignal } from '@/lib/lab/signals';
import type { ProposalLeg } from '@/lib/lab/paper-rules';
import { PAPER_STARTING_CASH } from '@/lib/lab/paper-rules';

export type ProposeResult = {
  thesis: string;
  risk_notes: string;
  legs: ProposalLeg[];
  engine: 'gemini' | 'heuristic';
};

export async function buildPaperProposal(input: {
  cash: number;
  equity: number;
  positions: { symbol: string; market_value: number }[];
  signals: LabSignal[];
}): Promise<ProposeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are a cold, rules-bound paper-portfolio allocator for a PERSONAL lab.
Hard rules: stocks/ETFs only (no options), max 4 positions, max 40% equity per name, cash available ${input.cash.toFixed(2)}, equity ${input.equity.toFixed(2)}.
Prefer liquid ETFs (SPY, QQQ, VTI, BND, SCHD, VXUS, GLD, TLT) unless signals strongly justify a stock.
Return ONLY JSON: {"thesis":"","risk_notes":"","legs":[{"symbol":"SPY","side":"buy","notional_usd":40,"asset_class":"etf"}]}
Signals: ${JSON.stringify(input.signals.slice(0, 12))}
Current positions: ${JSON.stringify(input.positions)}
If cash < 5, propose empty legs and explain in thesis.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.0-flash',
        contents: prompt,
      });
      const text = response?.text || '';
      const parsed = extractJson(text);
      if (parsed?.legs && Array.isArray(parsed.legs)) {
        return {
          thesis: String(parsed.thesis || 'Gemini paper proposal'),
          risk_notes: String(parsed.risk_notes || 'Not advice. Paper only.'),
          legs: parsed.legs as ProposalLeg[],
          engine: 'gemini',
        };
      }
    } catch {
      // heuristic fallback
    }
  }

  return heuristicPropose(input);
}

function heuristicPropose(input: {
  cash: number;
  equity: number;
  positions: { symbol: string; market_value: number }[];
  signals: LabSignal[];
}): ProposeResult {
  if (input.cash < 5) {
    return {
      thesis: 'Insufficient paper cash for new buys. Consider a sell leg or reset.',
      risk_notes: 'Heuristic engine. Not advice.',
      legs: [],
      engine: 'heuristic',
    };
  }

  const held = new Set(input.positions.map((p) => p.symbol));
  const signalSym =
    input.signals.map((s) => (s.symbol || '').toUpperCase()).find((s) => s && !held.has(s)) ||
    null;

  const sleeves: ProposalLeg[] = [];
  const budget = Math.min(input.cash, input.equity * 0.4);

  if (held.size === 0) {
    const core = Math.min(budget, PAPER_STARTING_CASH * 0.4);
    const ballast = Math.min(input.cash - core, PAPER_STARTING_CASH * 0.3);
    sleeves.push({ symbol: 'VTI', side: 'buy', notional_usd: round2(core), asset_class: 'etf' });
    if (ballast >= 5) {
      sleeves.push({
        symbol: 'BND',
        side: 'buy',
        notional_usd: round2(ballast),
        asset_class: 'etf',
      });
    }
  } else if (signalSym && held.size < 4 && budget >= 10) {
    sleeves.push({
      symbol: signalSym,
      side: 'buy',
      notional_usd: round2(Math.min(budget, 25)),
      asset_class: 'etf',
    });
  } else if (held.size < 4 && budget >= 10) {
    sleeves.push({
      symbol: held.has('SCHD') ? 'VXUS' : 'SCHD',
      side: 'buy',
      notional_usd: round2(Math.min(budget, 20)),
      asset_class: 'etf',
    });
  }

  return {
    thesis:
      held.size === 0
        ? 'Heuristic: start with global equity (VTI) + bond ballast (BND) under $100 paper constraints.'
        : `Heuristic: deploy idle cash toward diversification; signal hint=${signalSym || 'none'}.`,
    risk_notes:
      'Not financial advice. Paper fills only. Reference/Finnhub marks may differ from your broker.',
    legs: sleeves,
    engine: 'heuristic',
  };
}

function extractJson(text: string): Record<string, unknown> | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
