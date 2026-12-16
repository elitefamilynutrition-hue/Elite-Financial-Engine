import { getServiceSupabase } from '@/lib/supabase-admin';
import { computeLiveNetWorth } from '@/lib/analytics/net-worth';

export type HouseholdMemberInfo = {
  user_id: string;
  role: string;
  joined_at: string;
  email: string | null;
};

export type HouseholdSummary = {
  household_id: string;
  name: string;
  invite_code: string;
  my_role: string;
  members: HouseholdMemberInfo[];
  combined: {
    liquid_capital: number;
    investment_capital: number;
    revolving_debt: number;
    net_worth: number;
    accounts_counted: number;
  };
};

/**
 * Households the user belongs to, with member roster + combined Balance Sheet totals.
 * Service-role only; emails via auth admin when available.
 */
export async function loadHouseholdSummariesForUser(userId: string): Promise<HouseholdSummary[]> {
  const supabase = getServiceSupabase();

  const { data: memberships, error } = await supabase
    .from('household_members')
    .select('role, household_id, households(id, name, invite_code)')
    .eq('user_id', userId);

  if (error) {
    // Table may not exist until migration applied.
    if (/does not exist|schema cache/i.test(error.message || '')) return [];
    throw error;
  }
  if (!memberships?.length) return [];

  const summaries: HouseholdSummary[] = [];

  for (const m of memberships) {
    const houseRaw = m.households as
      | { id: string; name: string; invite_code: string }
      | { id: string; name: string; invite_code: string }[]
      | null;
    const house = Array.isArray(houseRaw) ? houseRaw[0] : houseRaw;
    if (!house?.id) continue;

    const { data: members, error: memErr } = await supabase
      .from('household_members')
      .select('user_id, role, joined_at')
      .eq('household_id', house.id);
    if (memErr) throw memErr;

    const memberInfos: HouseholdMemberInfo[] = [];
    for (const row of members || []) {
      let email: string | null = null;
      try {
        const { data: authUser } = await supabase.auth.admin.getUserById(row.user_id);
        email = authUser.user?.email ?? null;
      } catch {
        email = null;
      }
      memberInfos.push({
        user_id: row.user_id,
        role: row.role,
        joined_at: row.joined_at,
        email,
      });
    }

    const memberIds = memberInfos.map((x) => x.user_id);
    const { data: accounts, error: accErr } = await supabase
      .from('financial_accounts')
      .select(
        'current_balance, account_type, account_subtype, exclude_from_net_worth, user_id'
      )
      .in('user_id', memberIds);
    if (accErr) throw accErr;

    const nw = computeLiveNetWorth((accounts || []) as never);

    summaries.push({
      household_id: house.id,
      name: house.name,
      invite_code: house.invite_code,
      my_role: m.role,
      members: memberInfos,
      combined: {
        liquid_capital: nw.liquidCapital,
        investment_capital: nw.investmentCapital,
        revolving_debt: nw.revolvingDebt,
        net_worth: nw.netWorth,
        accounts_counted: (accounts || []).filter((a) => !a.exclude_from_net_worth).length,
      },
    });
  }

  return summaries;
}
