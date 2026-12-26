import { describe, expect, it } from 'vitest';
import {
  applyPaidOffBalanceOverrides,
  carriedPaidOffAccountIds,
} from '@/lib/plaid/paid-off-accounts';

describe('applyPaidOffBalanceOverrides', () => {
  it('zeros a paid-off loan even when Plaid still reports a remaining balance', () => {
    const next = applyPaidOffBalanceOverrides(
      [
        {
          plaid_account_id: 'moto-1',
          account_name: 'Indian Motorcycle',
          current_balance: 8421.55,
        },
        {
          plaid_account_id: 'checking-1',
          account_name: 'Checking',
          current_balance: 4200,
        },
      ],
      [{ plaid_account_id: 'moto-1', account_name: 'Indian Motorcycle' }]
    );

    expect(next[0].current_balance).toBe(0);
    expect(next[1].current_balance).toBe(4200);
  });

  it('zeros a rotated Plaid id when the paid-off loan name comes back', () => {
    const next = applyPaidOffBalanceOverrides(
      [
        {
          plaid_account_id: 'moto-rotated',
          account_name: 'Indian Motorcycle',
          current_balance: 120.4,
        },
      ],
      [{ plaid_account_id: 'moto-1', account_name: 'Indian Motorcycle' }]
    );

    expect(next[0].current_balance).toBe(0);
    expect(
      carriedPaidOffAccountIds(next, [
        { plaid_account_id: 'moto-1', account_name: 'Indian Motorcycle' },
      ])
    ).toEqual(['moto-rotated']);
  });
});
