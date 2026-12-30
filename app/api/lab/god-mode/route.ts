import { NextResponse } from 'next/server';
import { requireUser, requireLabAccess } from '@/lib/auth/require-user';
import { assertLabMfaIfRequired } from '@/lib/auth/mfa';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { checkRateLimit, rateLimitResponse } from '@/lib/http/rate-limit';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { isGodModeRole, type GodModeRole } from '@/lib/lab/god-mode/account-roles';
import { loadGodModeDesk } from '@/lib/lab/god-mode/book';
import { normalizeStatementDraft, type StatementDraft } from '@/lib/lab/god-mode/statement';

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

export async function GET() {
  try {
    const user = await gate();
    const desk = await loadGodModeDesk(user.id);
    return NextResponse.json({
      status: 'SUCCESS',
      lab_charter:
        'God Mode is limited to the 401(k) and Fidelity long-term books. Advisory only. No broker execution. Options learning lives in Playground.',
      gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      ...desk,
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-get');
  }
}

type GodModeBody = {
  action?: string;
  financial_account_id?: string;
  role?: string;
  draft?: StatementDraft;
  file_name?: string;
};

export async function POST(request: Request) {
  try {
    const user = await gate();
    const limited = checkRateLimit(`lab-god-mode:${user.id}`, 20, 60_000);
    if (!limited.ok) return rateLimitResponse(limited.retryAfterSec);

    const body = await readJsonBody<GodModeBody>(request);
    const action = body.action || '';
    const supabase = getServiceSupabase();

    if (action === 'map_account') {
      const accountId = (body.financial_account_id || '').trim();
      const role = body.role;
      if (!accountId) throw ApiError.badRequest('financial_account_id required.');
      if (role === '' || role == null) {
        const { error } = await supabase
          .from('lab_account_roles')
          .delete()
          .eq('user_id', user.id)
          .eq('financial_account_id', accountId);
        if (error) throw error;
        const desk = await loadGodModeDesk(user.id);
        return NextResponse.json({ status: 'SUCCESS', ...desk });
      }
      if (!isGodModeRole(role)) {
        throw ApiError.badRequest('role must be 401k | long_term | ignore.');
      }
      const { data: account } = await supabase
        .from('financial_accounts')
        .select('id')
        .eq('id', accountId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!account) throw ApiError.notFound('Account not found.');

      if (role !== 'ignore') {
        await supabase
          .from('lab_account_roles')
          .delete()
          .eq('user_id', user.id)
          .eq('role', role);
      }

      const { error } = await supabase.from('lab_account_roles').upsert(
        {
          user_id: user.id,
          financial_account_id: accountId,
          role: role as GodModeRole,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,financial_account_id' }
      );
      if (error) throw error;
      const desk = await loadGodModeDesk(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...desk });
    }

    if (action === 'confirm_statement') {
      const accountId = (body.financial_account_id || '').trim();
      if (!accountId || !body.draft) throw ApiError.badRequest('financial_account_id and draft required.');
      const { data: account } = await supabase
        .from('financial_accounts')
        .select('id, current_balance')
        .eq('id', accountId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!account) throw ApiError.notFound('Account not found.');

      const draft = normalizeStatementDraft(body.draft as unknown as Record<string, unknown>);
      if (draft.holdings.length === 0) {
        throw ApiError.badRequest('Confirm at least one holding from the statement. Do not invent a mix.');
      }

      await supabase
        .from('lab_statement_holdings')
        .delete()
        .eq('user_id', user.id)
        .eq('financial_account_id', accountId);

      const { data: upload, error: uploadErr } = await supabase
        .from('lab_statement_uploads')
        .insert({
          user_id: user.id,
          financial_account_id: accountId,
          file_name: body.file_name || null,
          as_of: draft.as_of,
          account_label: draft.account_label || null,
          status: 'confirmed',
          holdings_sum: draft.holdings_sum,
          notes: draft.notes || null,
        })
        .select('id')
        .single();
      if (uploadErr) throw uploadErr;

      const { error: holdErr } = await supabase.from('lab_statement_holdings').insert(
        draft.holdings.map((h) => ({
          user_id: user.id,
          financial_account_id: accountId,
          upload_id: upload.id,
          symbol: h.symbol,
          name: h.name,
          quantity: h.quantity,
          price: h.price,
          market_value: h.market_value,
          as_of: draft.as_of,
          source: 'statement',
        }))
      );
      if (holdErr) throw holdErr;

      const desk = await loadGodModeDesk(user.id);
      return NextResponse.json({ status: 'SUCCESS', ...desk });
    }

    throw ApiError.badRequest('Unknown action. Use map_account | confirm_statement.');
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-post');
  }
}
