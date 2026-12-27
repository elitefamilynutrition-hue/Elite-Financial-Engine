import { getServiceSupabase } from '@/lib/supabase-admin';
import { calculateMarginalBracket } from '@/lib/tax/brackets';
import { periodsRemainingInYear } from '@/lib/analytics/wealth-quota';
import type { PaystubDraft } from '@/lib/paystub/draft';

export async function findExistingPaystub(userId: string, draft: PaystubDraft) {
  const supabase = getServiceSupabase();
  const { data } = await supabase
    .from('paystub_records')
    .select('id')
    .eq('user_id', userId)
    .eq('pay_date', draft.pay_date)
    .eq('pay_period_end', draft.pay_period_end)
    .maybeSingle();
  return data;
}

export async function persistConfirmedPaystub(userId: string, draft: PaystubDraft) {
  const supabase = getServiceSupabase();
  const existing = await findExistingPaystub(userId, draft);

  const payload = {
    user_id: userId,
    pay_period_start: draft.pay_period_start,
    pay_period_end: draft.pay_period_end,
    pay_date: draft.pay_date,
    gross_pay: draft.gross_pay,
    federal_tax_withheld: draft.federal_tax_withheld,
    state_tax_withheld: draft.state_tax_withheld,
    local_tax_withheld: draft.local_tax_withheld,
    fica_medicare_tax: draft.fica_medicare_tax,
    pre_tax_401k: draft.pre_tax_401k,
    post_tax_roth_401k: draft.post_tax_roth_401k,
    employer_401k_match: draft.employer_401k_match,
    hsa_contribution: draft.hsa_contribution,
    healthcare_premiums: draft.healthcare_premiums,
    ytd_employee_deferrals: draft.ytd_employee_deferrals,
    ytd_employer_match: draft.ytd_employer_match,
    ytd_hsa: draft.ytd_hsa,
    ytd_gross_pay: draft.ytd_gross_pay,
    ytd_federal_tax_withheld: draft.ytd_federal_tax_withheld,
    ytd_state_tax_withheld: draft.ytd_state_tax_withheld,
    ytd_local_tax_withheld: draft.ytd_local_tax_withheld,
    ytd_pre_tax_401k: draft.ytd_pre_tax_401k,
    ytd_healthcare_premiums: draft.ytd_healthcare_premiums,
    net_pay: draft.net_pay,
  };

  let savedRecord;
  if (existing?.id) {
    const { data, error } = await supabase
      .from('paystub_records')
      .update(payload)
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    savedRecord = data;
  } else {
    const { data, error } = await supabase
      .from('paystub_records')
      .insert([payload])
      .select()
      .single();
    if (error) throw error;
    savedRecord = data;
  }

  const { data: userProfile } = await supabase
    .from('user_financial_profiles')
    .select('annual_gross_salary, annual_bonus_target, relationship_status')
    .eq('user_id', userId)
    .maybeSingle();

  if (userProfile) {
    const startMs = new Date(draft.pay_period_start).getTime();
    const endMs = new Date(draft.pay_period_end).getTime();
    const periodDays = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));

    let periodsPerYear = 24;
    if (periodDays <= 8) periodsPerYear = 52;
    else if (periodDays <= 14) periodsPerYear = 26;
    else if (periodDays >= 27) periodsPerYear = 12;

    const periodsRemaining = periodsRemainingInYear(periodsPerYear);
    const ytdPreTax401k = Number(draft.ytd_pre_tax_401k || 0);
    const ytdHsa = Number(draft.ytd_hsa || 0);
    const ytdHealthcarePremiums = Number(draft.ytd_healthcare_premiums || 0);
    const ytdGrossPay = Number(draft.ytd_gross_pay || 0);
    const ytdEmployee = Number(draft.ytd_employee_deferrals || 0);
    const ytdEmployer = Number(draft.ytd_employer_match || 0);

    const annualPreTax401k =
      ytdPreTax401k > 0
        ? ytdPreTax401k + draft.pre_tax_401k * periodsRemaining
        : draft.pre_tax_401k * periodsPerYear;
    const annualHsa =
      ytdHsa > 0 ? ytdHsa + draft.hsa_contribution * periodsRemaining : draft.hsa_contribution * periodsPerYear;
    const annualHealth =
      ytdHealthcarePremiums > 0
        ? ytdHealthcarePremiums + draft.healthcare_premiums * periodsRemaining
        : draft.healthcare_premiums * periodsPerYear;
    const annualPreTaxDeductions = annualPreTax401k + annualHsa + annualHealth;
    const annualGross =
      ytdGrossPay > 0
        ? ytdGrossPay + draft.gross_pay * periodsRemaining
        : Number(userProfile.annual_gross_salary || 0) || draft.gross_pay * periodsPerYear;
    const annualBonus = ytdGrossPay > 0 ? 0 : Number(userProfile.annual_bonus_target || 0);

    const dynamicBracket = calculateMarginalBracket({
      annualGross,
      annualBonus,
      annualPreTaxDeductions,
      filingStatus: userProfile.relationship_status || 'Single',
    });

    const profilePatch: Record<string, unknown> = {
      marginal_tax_bracket: dynamicBracket,
    };

    if (ytdEmployee + ytdEmployer + ytdHsa > 0) {
      if (ytdEmployee > 0) profilePatch.retirement_ytd_employee = ytdEmployee;
      if (ytdEmployer > 0) profilePatch.retirement_ytd_employer = ytdEmployer;
      if (ytdHsa > 0) profilePatch.retirement_ytd_hsa = ytdHsa;
      profilePatch.retirement_ytd_as_of = draft.pay_date;
      profilePatch.retirement_ytd_source = 'Paystub YTD';
    }

    await supabase.from('user_financial_profiles').update(profilePatch).eq('user_id', userId);
  }

  return {
    record: savedRecord,
    deduplicated: Boolean(existing?.id),
  };
}
