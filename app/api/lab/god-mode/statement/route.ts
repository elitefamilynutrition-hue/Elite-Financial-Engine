import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { extractPdfText } from '@/lib/lab/god-mode/pdf-text';
import {
  parseFidelityStatementText,
  statementMismatchWarning,
} from '@/lib/lab/god-mode/fidelity-statement';
import { normalizeStatementDraft, type StatementDraft } from '@/lib/lab/god-mode/statement';

export const maxDuration = 60;

const STATEMENT_OCR_PROMPT = `
You extract retirement or brokerage statement holdings. Return ONLY JSON:
{
  "account_label": "",
  "as_of": "YYYY-MM-DD or empty",
  "holdings": [{"symbol":"","name":"","quantity":0,"price":0,"market_value":0,"cost_basis":0}],
  "performance": {
    "beginning_value":0,
    "ending_value":0,
    "employee_contributions":0,
    "employer_contributions":0,
    "deposits":0,
    "deposits_ytd":0,
    "market_change":0,
    "market_change_ytd":0,
    "personal_return_pct":0,
    "cost_basis":0,
    "unrealized_gain":0,
    "dividends":0
  },
  "notes": ""
}
Include every fund, ETF, stock, cash, or stable-value line with a market value for ONE account only.
If the PDF contains multiple accounts, extract only the account whose ending value is closest to the target balance.
Exclude stock-plan / RSU / held-away lines. Skip holdings with a zero ending value.
Read employer contributions / company match from the 401(k) statement. Paystubs are not a source for match.
Do not invent funds that are not printed. If a field is missing, use empty string or 0.
`;

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

function previewResponse(
  fileName: string,
  draft: StatementDraft,
  warning?: string | null
) {
  return NextResponse.json({
    status: 'PREVIEW',
    draft,
    file_name: fileName,
    warning: warning || undefined,
  });
}

async function extractWithGemini(
  buffer: Buffer,
  mimeType: string,
  hint: { role: string | null; balance: number | null }
): Promise<StatementDraft> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return normalizeStatementDraft({ holdings: [] });
  }

  const ai = new GoogleGenAI({ apiKey });
  const prompt = `${STATEMENT_OCR_PROMPT}
Target role: ${hint.role || 'unknown'}
Target balance: ${hint.balance != null ? hint.balance : 'unknown'}
`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: [
          {
            inlineData: {
              data: buffer.toString('base64'),
              mimeType,
            },
          },
          prompt,
        ],
      });
      const text = response?.text || '';
      const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      return normalizeStatementDraft(parsed);
    } catch (error) {
      lastError = error;
      const geminiErr = error as { status?: number; message?: string };
      const retryable =
        geminiErr?.status === 503 || String(geminiErr?.message || '').includes('503');
      if (!retryable || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini extract failed');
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
    const [{ data: account }, { data: roleRow }] = await Promise.all([
      supabase
        .from('financial_accounts')
        .select('id, current_balance, account_name, custom_name')
        .eq('id', accountId)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('lab_account_roles')
        .select('role')
        .eq('user_id', user.id)
        .eq('financial_account_id', accountId)
        .maybeSingle(),
    ]);
    if (!account) throw ApiError.notFound('Account not found.');

    const role =
      roleRow?.role === '401k' || roleRow?.role === 'long_term' ? roleRow.role : null;
    const balance = account.current_balance == null ? null : Number(account.current_balance);
    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'application/pdf';
    const warnings: string[] = [];

    if (mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      try {
        const text = await extractPdfText(buffer);
        const parsed = parseFidelityStatementText(text, {
          role,
          balance,
          accountName: account.custom_name || account.account_name,
        });
        if (parsed && parsed.holdings.length > 0) {
          const mismatch = statementMismatchWarning(parsed, balance);
          return previewResponse(
            file.name,
            parsed,
            mismatch || parsed.notes || null
          );
        }
      } catch (error) {
        console.error('[lab-god-mode-statement] PDF text parse failed', error);
        warnings.push('Could not read text from that PDF. Trying OCR next.');
      }
    }

    try {
      const draft = await extractWithGemini(buffer, mimeType, { role, balance });
      if (draft.holdings.length === 0) {
        warnings.push(
          'No holdings were extracted. Enter the statement rows manually, then confirm. Investment Engine will not invent a fund mix.'
        );
      } else {
        const mismatch = statementMismatchWarning(draft, balance);
        if (mismatch) warnings.push(mismatch);
      }
      return previewResponse(file.name, draft, warnings.join(' ') || null);
    } catch (error) {
      console.error('[lab-god-mode-statement] Gemini extract failed', error);
      return previewResponse(
        file.name,
        normalizeStatementDraft({ holdings: [] }),
        'Statement extract failed. Enter the printed holdings manually, then confirm. Investment Engine will not invent a fund mix.'
      );
    }
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-statement');
  }
}
