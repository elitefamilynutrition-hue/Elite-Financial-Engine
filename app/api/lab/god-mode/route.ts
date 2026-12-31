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

const LAB_CHARTER =
  'Investment Engine is limited to the 401(k) and Fidelity long-term books. Advisory only. No broker execution. Options learning lives in Playground.';

async function gate() {
  const user = await requireUser();
  requireLabAccess(user);
  const supabase = await createServerSupabaseClient();
  await assertLabMfaIfRequired(supabase, user);
  return user;
}

async function deskPayload(userId: string) {
  const desk = await loadGodModeDesk(userId);
  return {
    status: 'SUCCESS',
    lab_charter: LAB_CHARTER,
    gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    ...desk,
  };
}

export async function GET() {
  try {
    const user = await gate();
    return NextResponse.json(await deskPayload(user.id));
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
  equity_pct?: number;
  bonds_pct?: number;
  cash_pct?: number;
  other_pct?: number;
  notes?: string;
};

function pct(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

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
        return NextResponse.json(await deskPayload(user.id));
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
      return NextResponse.json(await deskPayload(user.id));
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
          cost_basis: h.cost_basis,
          as_of: draft.as_of,
          source: 'statement',
        }))
      );
      if (holdErr) throw holdErr;

      const perf = draft.performance;
      const { error: perfErr } = await supabase.from('lab_statement_performance').upsert(
        {
          user_id: user.id,
          financial_account_id: accountId,
          as_of: draft.as_of,
          beginning_value: perf.beginning_value,
          ending_value: perf.ending_value,
          employee_contributions: perf.employee_contributions,
          employer_contributions: perf.employer_contributions,
          deposits: perf.deposits,
          deposits_ytd: perf.deposits_ytd,
          withdrawals: perf.withdrawals,
          market_change: perf.market_change,
          market_change_ytd: perf.market_change_ytd,
          personal_return_pct: perf.personal_return_pct,
          cost_basis: perf.cost_basis,
          unrealized_gain: perf.unrealized_gain,
          dividends: perf.dividends,
          vested_balance: perf.vested_balance,
          period_label: perf.period_label,
          source: 'statement',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,financial_account_id' }
      );
      if (perfErr) throw perfErr;

      const { data: roleRow } = await supabase
        .from('lab_account_roles')
        .select('role')
        .eq('user_id', user.id)
        .eq('financial_account_id', accountId)
        .maybeSingle();
      if (roleRow?.role === '401k' && (perf.employee_contributions != null || perf.employer_contributions != null)) {
        const profilePatch: Record<string, unknown> = {
          retirement_ytd_as_of: draft.as_of,
          retirement_ytd_source: 'Fidelity 401(k) statement',
          updated_at: new Date().toISOString(),
        };
        if (perf.employee_contributions != null) profilePatch.retirement_ytd_employee = perf.employee_contributions;
        if (perf.employer_contributions != null) profilePatch.retirement_ytd_employer = perf.employer_contributions;
        await supabase.from('user_financial_profiles').update(profilePatch).eq('user_id', user.id);
      }

      return NextResponse.json(await deskPayload(user.id));
    }

    if (action === 'save_policy') {
      const role = body.role;
      if (role !== '401k' && role !== 'long_term') {
        throw ApiError.badRequest('role must be 401k | long_term.');
      }
      const equity = pct(body.equity_pct, 0);
      const bonds = pct(body.bonds_pct, 0);
      const cash = pct(body.cash_pct, 0);
      const other = pct(body.other_pct, 0);
      const sum = equity + bonds + cash + other;
      if (Math.abs(sum - 100) > 1) {
        throw ApiError.badRequest('Policy percents must add up to 100.');
      }
      const { error } = await supabase.from('lab_sleeve_policies').upsert(
        {
          user_id: user.id,
          role,
          equity_pct: equity,
          bonds_pct: bonds,
          cash_pct: cash,
          other_pct: other,
          notes: String(body.notes || ''),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,role' }
      );
      if (error) throw error;
      return NextResponse.json(await deskPayload(user.id));
    }

    throw ApiError.badRequest('Unknown action. Use map_account | confirm_statement | save_policy.');
  } catch (error) {
    return toErrorResponse(error, 'lab-god-mode-post');
  }
}
