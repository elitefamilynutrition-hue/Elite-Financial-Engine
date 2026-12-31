import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { normalizeStatementDraft } from '@/lib/lab/god-mode/statement';

const STATEMENT_OCR_PROMPT = `
You extract retirement or brokerage statement holdings. Return ONLY JSON:
{
  "account_label": "",
  "as_of": "YYYY-MM-DD or empty",
  "holdings": [{"symbol":"","name":"","quantity":0,"price":0,"market_value":0}],
  "notes": ""
}
Include every fund, ETF, stock, cash, or stable-value line with a market value.
Do not invent funds that are not printed. If a field is missing, use empty string or 0.
`;

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

export async function POST(request: Request) {
  try {
    const user = await gate();
    const limited = checkRateLimit(`lab-god-mode-statement:${user.id}`, 10, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const formData = await request.formData();
    const file = formData.get('statement') as File | null;
    const accountId = String(formData.get('financial_account_id') || '').trim();
    if (!file) throw ApiError.badRequest('statement file required.');
    if (!accountId) throw ApiError.badRequest('financial_account_id required.');

    const supabase = getServiceSupabase();
    const { data: account } = await supabase
      .from('financial_accounts')
      .select('id')
      .eq('id', accountId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!account) throw ApiError.notFound('Account not found.');

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json({
        status: 'PREVIEW',
        draft: normalizeStatementDraft({ holdings: [] }),
        file_name: file.name,
        warning:
          'GEMINI_API_KEY is not configured. Enter the statement holdings manually, then confirm. Investment Engine will not invent a fund mix.',
      });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: [
        {
          inlineData: {
            data: buffer.toString('base64'),
            mimeType: file.type || 'application/pdf',
          },
        },
        STATEMENT_OCR_PROMPT,
      ],
    });
    const text = response?.text || '';
    const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      throw ApiError.badRequest('Could not extract holdings from that statement. Enter them manually.');
    }

    return NextResponse.json({
      status: 'PREVIEW',
      draft: normalizeStatementDraft(parsed),
      file_name: file.name,
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-statement');
  }
}
