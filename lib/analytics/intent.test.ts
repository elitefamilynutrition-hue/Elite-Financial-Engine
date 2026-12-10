import { describe, expect, it } from 'vitest';
import {
  countsTowardCategoryBurn,
  isExcludedFromBurn,
  isInternalTransfer,
  resolveIntent,
} from '@/lib/analytics/intent';

describe('resolveIntent', () => {
  it('honors user override', () => {
    expect(
      resolveIntent({
        amount: 50,
        name: 'Spotify',
        user_intent_override: 'creep',
        transaction_intent: 'survival',
      })
    ).toBe('creep');
  });

  it('treats reimbursed as transfer', () => {
    expect(
      resolveIntent({
        amount: 100,
        name: 'Hotel',
        override_reason: 'reimbursed',
      })
    ).toBe('transfer');
  });

  it('defaults discretionary keywords to creep', () => {
    expect(
      resolveIntent({
        amount: 40,
        name: 'Spotify Premium',
        category: 'Entertainment',
      })
    ).toBe('creep');
  });

  it('treats merchandise as creep even if DB intent is stale survival', () => {
    expect(
      resolveIntent({
        amount: 180,
        name: 'CREED',
        category: 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE',
        transaction_intent: 'survival',
      })
    ).toBe('creep');
  });

  it('treats auto loan payments as offense not survival', () => {
    expect(
      resolveIntent({
        amount: 420,
        name: 'BRIDGECREST',
        category: 'LOAN_PAYMENTS_CAR_PAYMENT',
        transaction_intent: 'survival',
      })
    ).toBe('offense');
  });

  it('honors user_category_override for intent', () => {
    expect(
      resolveIntent({
        amount: 50,
        name: 'Weird',
        category: 'RENT_AND_UTILITIES_RENT',
        user_category_override: 'ENTERTAINMENT_TV_AND_MOVIES',
        transaction_intent: 'survival',
      })
    ).toBe('creep');
  });
});

describe('isInternalTransfer / isExcludedFromBurn', () => {
  it('flags transfer categories', () => {
    expect(
      isInternalTransfer({
        amount: 500,
        name: 'Payment',
        category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
      })
    ).toBe(true);
  });

  it('excludes override reasons and explicit burn flags', () => {
    expect(isExcludedFromBurn({ amount: 10, exclude_from_burn: true })).toBe(true);
    expect(isExcludedFromBurn({ amount: 10, override_reason: 'one_off' })).toBe(true);
    expect(countsTowardCategoryBurn({ amount: 10, pending: true, name: 'Coffee' })).toBe(false);
  });
});
