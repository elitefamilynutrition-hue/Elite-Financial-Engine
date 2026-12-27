import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { toErrorResponse } from '@/lib/http/api-error';
import { normalizePaystubDraft } from '@/lib/paystub/draft';
import { findExistingPaystub } from '@/lib/paystub/persist';

const PAYSTUB_OCR_PROMPT = `
You are a forensic payroll extraction engine. Analyze this paystub document and extract the exact fields into a strict JSON object:
- pay_period_start (YYYY-MM-DD string)
- pay_period_end (YYYY-MM-DD string)
- pay_date (YYYY-MM-DD string)
- gross_pay (number)
- federal_tax_withheld (number)
- state_tax_withheld (number)
- local_tax_withheld (number) — city/local income tax withheld for THIS pay period only (0 if none)
- fica_medicare_tax (number)
- pre_tax_401k (number) — employee traditional/pre-tax 401(k) for THIS pay period only
- post_tax_roth_401k (number) — employee Roth 401(k) for THIS pay period only
- employer_401k_match (number) — employer match / company contribution for THIS pay period only
- hsa_contribution (number) — employee HSA for THIS pay period only
- healthcare_premiums (number) — pre-tax medical/dental/vision premiums for THIS pay period only
- net_pay (number)
- ytd_gross_pay (number) — calendar year-to-date gross pay if printed; else 0
- ytd_federal_tax_withheld (number) — calendar year-to-date federal income tax withheld (exclude SS/Medicare) if printed; else 0
- ytd_state_tax_withheld (number) — calendar year-to-date state income tax withheld if printed; else 0
- ytd_local_tax_withheld (number) — calendar year-to-date city/local income tax withheld if printed; else 0
- ytd_pre_tax_401k (number) — calendar year-to-date traditional/pre-tax 401(k) ONLY (exclude Roth 401k) if printed; else 0
- ytd_roth_401k (number) — calendar year-to-date Roth 401(k) ONLY if printed; else 0
- ytd_healthcare_premiums (number) — calendar year-to-date pre-tax medical/dental/vision premiums if printed; else 0
- ytd_employee_deferrals (number) — calendar year-to-date combined employee Traditional 401(k) + Roth 401(k) total if printed; else 0
- ytd_employer_match (number) — calendar year-to-date employer match if printed; else 0
- ytd_hsa (number) — calendar year-to-date HSA if printed; else 0

Return ONLY valid JSON with these exact keys. If a date field is missing, default to the pay_date or today's date. If a monetary field is missing, default to 0.00. Do not confuse period amounts with YTD columns.
`;

export async function POST(request: Request) {
  try {
    const authSupabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await authSupabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized session.' }, { status: 401 });
    }

    await requireActiveSubscription(user);

    const limited = checkRateLimit(`vision:${user.id}`, 10, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is not configured.' }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get('paystub') as File;

    if (!file) {
      return NextResponse.json({ error: 'No paystub file provided in form data.' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const fileBase64 = buffer.toString('base64');
    const mimeType = file.type;

    const ai = new GoogleGenAI({ apiKey });

    let response: { text?: string } | null = null;
    const maxRetries = 3;
    const delays = [1500, 3000];

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.6-flash',
          contents: [
            {
              inlineData: {
                data: fileBase64,
                mimeType: mimeType,
              },
            },
            PAYSTUB_OCR_PROMPT,
          ],
        });
        if (response?.text) break;
      } catch (err: unknown) {
        const geminiErr = err as { status?: number; message?: string };
        const isUnavailable = geminiErr?.status === 503 || geminiErr?.message?.includes('503');
        if (isUnavailable && attempt < maxRetries - 1) {
          console.warn(
            `Gemini 503 spike detected on vision upload. Retrying attempt ${attempt + 2}/${maxRetries}...`
          );
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        } else {
          throw err;
        }
      }
    }

    const textResponse = response?.text || '';
    const cleanedJson = textResponse.replace(/```json/g, '').replace(/```/g, '').trim();

    let parsedData: Record<string, unknown>;
    try {
      parsedData = JSON.parse(cleanedJson) as Record<string, unknown>;
    } catch {
      console.error('Failed to parse Gemini OCR JSON:', textResponse);
      return NextResponse.json({ error: 'Failed to extract structured data from paystub.' }, { status: 422 });
    }

    const draft = normalizePaystubDraft(parsedData);
    const existingStub = await findExistingPaystub(user.id, draft);

    return NextResponse.json({
      status: 'PREVIEW',
      draft,
      duplicate: Boolean(existingStub?.id),
      file_name: file.name,
    });
  } catch (error: unknown) {
    return toErrorResponse(error, 'telemetry-vision');
  }
}
