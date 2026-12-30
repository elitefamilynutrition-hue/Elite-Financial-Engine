import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { isP2PName, merchantNetKey } from '@/lib/analytics/merchants';
import { CATEGORY_BUCKETS } from '@/lib/analytics/category-buckets';
import { loadClassificationState } from '@/lib/data/classification-state';

export async function POST() {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);

    const limited = checkRateLimit(`p2p-suggest:${user.id}`, 6, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw ApiError.badRequest('GEMINI_API_KEY is not configured.');

    const supabase = getServiceSupabase();
    const state = await loadClassificationState(user.id);
    const learned = new Set(state.rules.map((rule) => `${rule.match_kind}:${rule.match_key}`));

    const since = new Date();
    since.setDate(since.getDate() - 90);
    const { data, error } = await supabase
      .from('transactions')
      .select('id, date, name, merchant_name, amount, category, user_spend_category, user_intent_override')
      .eq('user_id', user.id)
      .gte('date', since.toISOString().slice(0, 10))
      .order('date', { ascending: false })
      .limit(400);
    if (error) throw error;

    const candidates = (data || [])
      .filter((tx) => isP2PName(tx.name, tx.merchant_name))
      .filter((tx) => !tx.user_spend_category && !tx.user_intent_override)
      .filter((tx) => {
        const key = merchantNetKey(tx.name, tx.merchant_name);
        return !learned.has(`person:${key}`) && !learned.has(`merchant:${key}`);
      })
      .slice(0, 25)
      .map((tx) => ({
        id: tx.id,
        date: tx.date,
        name: tx.name,
        amount: Number(tx.amount || 0),
        category: tx.category,
        match_key: merchantNetKey(tx.name, tx.merchant_name),
      }));

    if (candidates.length === 0) {
      return NextResponse.json({ status: 'SUCCESS', suggestions: [] });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = `You classify peer-to-peer payments for a household budget app.
Known spend categories: ${CATEGORY_BUCKETS.map((b) => b.id).join(', ')}.
Intents: survival, creep, offense, transfer.

For each row, suggest:
- spend_category
- intent
- match_kind: person or merchant
- applies_to_categories: array if this person typically reimburses shared bills
- reason: short

Return ONLY a JSON array of objects with keys:
id, spend_category, intent, match_kind, applies_to_categories, reason

Transactions:
${JSON.stringify(candidates, null, 2)}
`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: [prompt],
    });
    const text = (response.text || '').replace(/```json/g, '').replace(/```/g, '').trim();
    let suggestions: unknown;
    try {
      suggestions = JSON.parse(text);
    } catch {
      throw ApiError.badRequest('AI suggestion parsing failed.');
    }

    return NextResponse.json({
      status: 'SUCCESS',
      suggestions: Array.isArray(suggestions) ? suggestions : [],
      candidates,
    });
  } catch (error) {
    return toErrorResponse(error, 'p2p-suggest');
  }
}
