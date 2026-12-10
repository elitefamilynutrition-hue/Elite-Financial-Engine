import { getServiceSupabase } from '@/lib/supabase-admin';

export type ReadOnlySuggestion = {
  kind: 'concentration' | 'cash_drag' | 'single_name' | 'missing_ballast';
  severity: 'info' | 'watch' | 'high';
  title: string;
  detail: string;
};

/**
 * Fidelity/Plaid = read-only coaching. Never places broker orders.
 */
export async function buildReadOnlySuggestions(userId: string): Promise<{
  accounts_considered: number;
  suggestions: ReadOnlySuggestion[];
}> {
  const supabase = getServiceSupabase();
  const { data: accounts } = await supabase
    .from('financial_accounts')
    .select('account_name, custom_name, account_type, current_balance, exclude_from_net_worth')
    .eq('user_id', userId);

  const live = (accounts || []).filter((a) => !a.exclude_from_net_worth);
  const suggestions: ReadOnlySuggestion[] = [];

  if (live.length === 0) {
    return {
      accounts_considered: 0,
      suggestions: [
        {
          kind: 'missing_ballast',
          severity: 'info',
          title: 'No linked accounts in view',
          detail:
            'Link banks/brokerage via Plaid on the dashboard for read-only rebalance hints. Paper playground does not need this.',
        },
      ],
    };
  }

  const investments = live.filter((a) =>
    String(a.account_type || '')
      .toLowerCase()
      .match(/investment|brokerage|401|ira/)
  );
  const depository = live.filter((a) =>
    String(a.account_type || '')
      .toLowerCase()
      .match(/depository|checking|savings/)
  );

  const invTotal = investments.reduce((s, a) => s + Math.max(0, Number(a.current_balance || 0)), 0);
  const cashTotal = depository.reduce((s, a) => s + Math.max(0, Number(a.current_balance || 0)), 0);
  const total = invTotal + cashTotal;

  if (total > 0 && cashTotal / total > 0.35) {
    suggestions.push({
      kind: 'cash_drag',
      severity: 'watch',
      title: 'Elevated cash vs invested',
      detail: `About ${((cashTotal / total) * 100).toFixed(0)}% of considered balances sit in depository accounts. If intentional (runway), ignore; else consider a written deploy plan in Fidelity (manual).`,
    });
  }

  if (investments.length === 1 && invTotal > 0) {
    suggestions.push({
      kind: 'single_name',
      severity: 'watch',
      title: 'Single investment account concentration',
      detail: `Only one investment/brokerage sleeve detected (${investments[0].custom_name || investments[0].account_name}). Review diversification inside Fidelity — Lab will not trade it.`,
    });
  }

  if (investments.length >= 3) {
    suggestions.push({
      kind: 'concentration',
      severity: 'info',
      title: 'Multi-sleeve brokerage footprint',
      detail:
        'Multiple investment accounts linked. Weekly habit: check overlap (same ETF in 401k + brokerage) and target weights. Suggestions only.',
    });
  }

  if (!investments.some((a) => /ira|401/i.test(String(a.account_name || '')))) {
    suggestions.push({
      kind: 'missing_ballast',
      severity: 'info',
      title: 'No obvious retirement sleeve labeled',
      detail:
        'If you have a Fidelity 401k/IRA, link or rename it for clearer snapshots. Not a recommendation to open products.',
    });
  }

  return { accounts_considered: live.length, suggestions };
}
