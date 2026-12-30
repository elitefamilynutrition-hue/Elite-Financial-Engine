import { describe, expect, it } from 'vitest';
import {
  computeSystemIntent,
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

  it('keeps a partial split in the original spend bucket', () => {
    expect(
      resolveIntent({
        amount: 1138,
        name: 'The Learning Experience',
        category: 'GENERAL_SERVICES_CHILDCARE',
        override_reason: 'reimbursed',
        reimbursed_amount: 569,
        user_spend_category: 'daycare',
      })
    ).toBe('survival');
  });

  it('honors a learned SRP utility rule', () => {
    expect(
      resolveIntent({
        amount: 180,
        name: 'SRP',
        learned_spend_category: 'utilities',
        learned_intent: 'survival',
      })
    ).toBe('survival');
  });

  it('keeps landlord Zelle rent in survival', () => {
    expect(
      resolveIntent({
        amount: 3000,
        name: 'Zelle payment to GEOFFREY GASCOIGNE JPM99d4x9wx0',
        category: 'RENT_AND_UTILITIES_RENT',
      })
    ).toBe('survival');
  });

  it('treats a linked Synchrony checking payoff as transfer', () => {
    expect(
      resolveIntent({
        amount: 500,
        name: 'Synchrony',
        linked_card_payoff: true,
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

  it('treats auto loan payments as survival (required debt service)', () => {
    expect(
      resolveIntent({
        amount: 420,
        name: 'BRIDGECREST',
        category: 'LOAN_PAYMENTS_CAR_PAYMENT',
        transaction_intent: 'offense',
      })
    ).toBe('survival');
  });

  it('treats Costco as survival even when PFC is merchandise', () => {
    expect(
      resolveIntent({
        amount: 210,
        name: 'COSTCO WHSE #0421',
        category: 'GENERAL_MERCHANDISE_SUPERSTORES',
        transaction_intent: 'creep',
      })
    ).toBe('survival');
  });

  it('treats WHOOP as creep', () => {
    expect(
      resolveIntent({
        amount: 30,
        name: 'WHOOP',
        category: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
        transaction_intent: 'survival',
      })
    ).toBe('creep');
  });

  it('treats Amex ACH payoff as transfer, not survival', () => {
    expect(
      resolveIntent({
        amount: 2400,
        name: 'AMERICAN EXPRESS ACH PMT M9790',
        category: 'LOAN_PAYMENTS_OTHER_PAYMENT',
        transaction_intent: 'survival',
      })
    ).toBe('transfer');
  });

  it('treats To Loan account moves as transfer', () => {
    expect(
      resolveIntent({
        amount: 6000,
        name: 'To Loan 0400',
        category: 'LOAN_PAYMENTS_OTHER_PAYMENT',
        transaction_intent: 'survival',
      })
    ).toBe('transfer');
  });

  it('treats generic LOAN_PAYMENTS_OTHER as transfer', () => {
    expect(
      resolveIntent({
        amount: 2500,
        name: 'Online Banking payment',
        category: 'LOAN_PAYMENTS_OTHER_PAYMENT',
        transaction_intent: 'survival',
      })
    ).toBe('transfer');
  });

  it('keeps Bridgecrest survival even under OTHER loan PFC via merchant hint', () => {
    expect(
      resolveIntent({
        amount: 420,
        name: 'BRIDGECREST',
        category: 'LOAN_PAYMENTS_OTHER_PAYMENT',
        transaction_intent: 'transfer',
      })
    ).toBe('survival');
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

describe('computeSystemIntent', () => {
  it('ignores user override when rewriting system labels', () => {
    expect(
      computeSystemIntent({
        amount: 30,
        name: 'WHOOP',
        category: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
        user_intent_override: 'survival',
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

  it('does not flag Bridgecrest loan payment as internal transfer', () => {
    expect(
      isInternalTransfer({
        amount: 420,
        name: 'BRIDGECREST',
        category: 'LOAN_PAYMENTS_CAR_PAYMENT',
      })
    ).toBe(false);
  });

  it('excludes override reasons and explicit burn flags', () => {
    expect(isExcludedFromBurn({ amount: 10, exclude_from_burn: true })).toBe(true);
    expect(isExcludedFromBurn({ amount: 10, override_reason: 'one_off' })).toBe(true);
    expect(countsTowardCategoryBurn({ amount: 10, pending: true, name: 'Coffee' })).toBe(false);
  });
});
