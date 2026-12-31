import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import {
  canAccessLab,
  getAdminEmailAllowlist,
  isAdminEmail,
  isLabEnabled,
  isRagTaxEnabled,
} from '@/lib/auth/admin';
import { toErrorResponse } from '@/lib/http/api-error';
import { countInvestmentReviewAccounts } from '@/lib/lab/god-mode/book';

/** Mask email for debugging without leaking full address in screenshots. */
function emailHint(email: string | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!local || !domain) return null;
  const prefix = local.slice(0, Math.min(3, local.length));
  return `${prefix}***@${domain.toLowerCase()}`;
}

/**
 * Client-safe Lab visibility probe (does not leak the admin allowlist).
 */
export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const labEnabled = isLabEnabled();
    const allowed = canAccessLab(user);
    const admin = isAdminEmail(user);
    const allowlistCount = getAdminEmailAllowlist().length;
    let investmentReviewCount = 0;
    if (allowed && user?.id) {
      try {
        investmentReviewCount = await countInvestmentReviewAccounts(user.id);
      } catch {
        investmentReviewCount = 0;
      }
    }

    return NextResponse.json({
      lab_enabled: labEnabled,
      lab_allowed: allowed,
      is_admin: admin,
      signed_in: Boolean(user),
      email_hint: emailHint(user?.email),
      email_domain: user?.email ? user.email.split('@')[1]?.toLowerCase() || null : null,
      admin_emails_configured: allowlistCount > 0,
      admin_emails_count: allowlistCount,
      rag_tax_enabled: isRagTaxEnabled() && allowed,
      mfa_enforcement: (process.env.ENFORCE_MFA_FOR_LAB || '').trim().toLowerCase() === 'true',
      investment_review_count: investmentReviewCount,
    });
  } catch (error) {
    return toErrorResponse(error, 'lab-access');
  }
}
