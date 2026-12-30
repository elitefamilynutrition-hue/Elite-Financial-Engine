import { describe, expect, it } from 'vitest';
import { annotateTransaction, resolveSpendCategory } from '@/lib/analytics/classification';

describe('classification rules', () => {
  it('applies a learned SRP utilities rule', () => {
    const annotated = annotateTransaction(
      { id: '1', name: 'SRP BILL PAY', amount: 210, account_id: 'chk' },
      {
        rules: [
          {
            id: 'r1',
            match_key: 'srp',
            match_kind: 'merchant',
            spend_category: 'utilities',
            intent: 'survival',
          },
        ],
        reimbursements: [],
      },
      [{ plaid_account_id: 'chk', account_type: 'depository', account_name: 'Checking' }]
    );
    expect(resolveSpendCategory(annotated)).toBe('utilities');
    expect(annotated.learned_intent).toBe('survival');
  });
});
