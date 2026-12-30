import { describe, expect, it } from 'vitest';
import {
  isBareCardBrandPayoff,
  isCardPayoffTransfer,
  isLinkedCardPayoff,
  merchantDisplayName,
  merchantNetKey,
} from '@/lib/analytics/merchants';

describe('merchantNetKey', () => {
  it('collapses Zelle confirmation codes to the person', () => {
    expect(merchantNetKey('Zelle payment to GEOFFREY GASCOIGNE JPM99d4x9wx0')).toBe(
      'geoffrey gascoigne'
    );
    expect(merchantNetKey('Zelle payment to GEOFFREY GASCOIGNE JPM99d1s42cp')).toBe(
      'geoffrey gascoigne'
    );
    expect(merchantDisplayName('Zelle payment from NICOLE CANNELL JPM99abc1234')).toBe(
      'Nicole Cannell'
    );
  });
});

describe('card payoff detection', () => {
  it('treats a checking Synchrony payoff as a linked card payment', () => {
    expect(
      isLinkedCardPayoff(
        { name: 'Synchrony', account_id: 'chk' },
        [
          { plaid_account_id: 'chk', account_type: 'depository', account_name: 'Checking' },
          { plaid_account_id: 'cc', account_type: 'credit', account_name: 'Synchrony Card' },
        ]
      )
    ).toBe(true);
  });

  it('does not treat Zelle rent as a card payoff', () => {
    expect(
      isCardPayoffTransfer(
        'Zelle payment to GEOFFREY GASCOIGNE JPM99d4x9wx0',
        null,
        'RENT_AND_UTILITIES_RENT'
      )
    ).toBe(false);
  });

  it('treats a bare card-brand checking row as a payoff', () => {
    expect(isBareCardBrandPayoff('Synchrony', null, 'depository')).toBe(true);
    expect(isBareCardBrandPayoff('Synchrony', null, 'credit')).toBe(false);
  });
});
