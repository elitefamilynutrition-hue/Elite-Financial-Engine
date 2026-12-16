import { describe, expect, it } from 'vitest';
import type { Transaction } from 'plaid';
import { classifyPlaidTransaction, toCategoryString } from '@/lib/plaid/classify';

function fakeTx(partial: Partial<Transaction> & { name: string }): Transaction {
  return {
    ...partial,
    account_id: partial.account_id ?? 'acc',
    amount: partial.amount ?? 25,
    iso_currency_code: partial.iso_currency_code ?? 'USD',
    unofficial_currency_code: partial.unofficial_currency_code ?? null,
    category: partial.category ?? null,
    category_id: partial.category_id ?? null,
    check_number: partial.check_number ?? null,
    date: partial.date ?? '2026-01-15',
    datetime: partial.datetime ?? null,
    authorized_date: partial.authorized_date ?? null,
    authorized_datetime: partial.authorized_datetime ?? null,
    location: (partial.location ?? {}) as Transaction['location'],
    name: partial.name,
    merchant_name: partial.merchant_name ?? null,
    payment_meta: (partial.payment_meta ?? {}) as Transaction['payment_meta'],
    payment_channel: partial.payment_channel ?? 'online',
    pending: partial.pending ?? false,
    pending_transaction_id: partial.pending_transaction_id ?? null,
    account_owner: partial.account_owner ?? null,
    transaction_id: partial.transaction_id ?? 'tx1',
    transaction_code: partial.transaction_code ?? null,
    transaction_type: partial.transaction_type ?? 'place',
    personal_finance_category: partial.personal_finance_category ?? null,
  } as Transaction;
}

describe('classifyPlaidTransaction', () => {
  it('marks account transfers as transfer', () => {
    const result = classifyPlaidTransaction(
      fakeTx({
        name: 'Transfer to Savings',
        personal_finance_category: {
          primary: 'TRANSFER_OUT',
          detailed: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
          confidence_level: 'VERY_HIGH',
        },
      })
    );
    expect(result.is_internal_transfer).toBe(true);
    expect(result.transaction_intent).toBe('transfer');
  });

  it('does not treat Chase-branded spend as a transfer', () => {
    const result = classifyPlaidTransaction(
      fakeTx({
        name: 'Chase Sapphire Dining',
        merchant_name: 'Local Bistro',
        personal_finance_category: {
          primary: 'FOOD_AND_DRINK',
          detailed: 'FOOD_AND_DRINK_RESTAURANT',
          confidence_level: 'HIGH',
        },
      })
    );
    expect(result.is_internal_transfer).toBe(false);
    expect(result.transaction_intent).not.toBe('transfer');
  });

  it('marks Amex ACH payoff as transfer', () => {
    const result = classifyPlaidTransaction(
      fakeTx({
        name: 'AMERICAN EXPRESS ACH PMT M9790',
        amount: 1500,
        personal_finance_category: {
          primary: 'LOAN_PAYMENTS',
          detailed: 'LOAN_PAYMENTS_OTHER_PAYMENT',
          confidence_level: 'HIGH',
        },
      })
    );
    expect(result.is_internal_transfer).toBe(true);
    expect(result.transaction_intent).toBe('transfer');
  });

  it('marks Costco as survival despite merchandise PFC', () => {
    const result = classifyPlaidTransaction(
      fakeTx({
        name: 'COSTCO WHSE',
        amount: 180,
        personal_finance_category: {
          primary: 'GENERAL_MERCHANDISE',
          detailed: 'GENERAL_MERCHANDISE_SUPERSTORES',
          confidence_level: 'HIGH',
        },
      })
    );
    expect(result.transaction_intent).toBe('survival');
  });

  it('marks auto loan as survival not offense', () => {
    const result = classifyPlaidTransaction(
      fakeTx({
        name: 'BRIDGECREST',
        amount: 420,
        personal_finance_category: {
          primary: 'LOAN_PAYMENTS',
          detailed: 'LOAN_PAYMENTS_CAR_PAYMENT',
          confidence_level: 'VERY_HIGH',
        },
      })
    );
    expect(result.transaction_intent).toBe('survival');
  });
});

describe('toCategoryString', () => {
  it('prefers PFC detailed when present', () => {
    expect(
      toCategoryString(
        fakeTx({
          name: 'Groceries',
          personal_finance_category: {
            primary: 'FOOD_AND_DRINK',
            detailed: 'FOOD_AND_DRINK_GROCERIES',
            confidence_level: 'VERY_HIGH',
          },
        })
      )
    ).toBe('FOOD_AND_DRINK_GROCERIES');
  });
});
