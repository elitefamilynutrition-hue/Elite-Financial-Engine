import { getServiceSupabase } from '@/lib/supabase-admin';
import type { ClassificationRule, ClassificationState, ReimbursementAllocation } from '@/lib/analytics/classification';

function missingRelation(message: string | undefined): boolean {
  return /does not exist|schema cache|could not find/i.test(message || '');
}

export async function loadClassificationState(userId: string): Promise<ClassificationState> {
  const supabase = getServiceSupabase();

  const [rulesRes, reimbursementsRes] = await Promise.all([
    supabase
      .from('classification_rules')
      .select('id, match_key, match_kind, spend_category, intent, applies_to_categories')
      .eq('user_id', userId),
    supabase
      .from('transaction_reimbursements')
      .select('outflow_tx_id, inflow_tx_id, amount')
      .eq('user_id', userId),
  ]);

  if (rulesRes.error && !missingRelation(rulesRes.error.message)) throw rulesRes.error;
  if (reimbursementsRes.error && !missingRelation(reimbursementsRes.error.message)) {
    throw reimbursementsRes.error;
  }

  return {
    rules: (rulesRes.data || []) as ClassificationRule[],
    reimbursements: ((reimbursementsRes.data || []) as ReimbursementAllocation[]).map((row) => ({
      ...row,
      amount: Number(row.amount || 0),
    })),
  };
}
