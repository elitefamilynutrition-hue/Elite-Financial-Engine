import { describe, expect, it } from 'vitest';
import { computeLiveNetWorth, operationalAccounts } from '@/lib/analytics/net-worth';

describe('computeLiveNetWorth', () => {
  it('omits paid-off Plaid loans from revolving debt and net worth', () => {
    const nw = computeLiveNetWorth([
      { account_type: 'depository', current_balance: 10_000 },
      { account_type: 'investment', current_balance: 20_000 },
      { account_type: 'loan', current_balance: 8_000, status: 'paid_off' },
      { account_type: 'credit', current_balance: 1_200 },
    ]);

    expect(nw.revolvingDebt).toBe(1_200);
    expect(nw.netWorth).toBe(28_800);
  });

  it('still honors exclude_from_net_worth independently of payoff status', () => {
    const live = operationalAccounts([
      { account_type: 'depository', current_balance: 5_000, exclude_from_net_worth: true },
      { account_type: 'loan', current_balance: 0, status: 'paid_off' },
      { account_type: 'loan', current_balance: 3_000, status: 'active' },
    ]);

    expect(live).toHaveLength(1);
    expect(live[0].current_balance).toBe(3_000);
  });
});
