import { describe, expect, it } from 'vitest';
import { guessGodModeRole } from '@/lib/lab/god-mode/account-roles';
import { normalizeStatementDraft, statementBalanceMismatch } from '@/lib/lab/god-mode/statement';

describe('god mode account roles', () => {
  it('guesses 401k from plan labels', () => {
    expect(
      guessGodModeRole({
        id: '1',
        account_name: 'Workplace 401(k)',
        account_type: 'investment',
        account_subtype: '401k',
      })
    ).toBe('401k');
  });

  it('guesses long-term for a Fidelity brokerage', () => {
    expect(
      guessGodModeRole({
        id: '2',
        account_name: 'Fidelity Individual',
        account_type: 'investment',
        account_subtype: 'brokerage',
      })
    ).toBe('long_term');
  });
});

describe('statement holdings', () => {
  it('normalizes uploaded funds without inventing rows', () => {
    const draft = normalizeStatementDraft({
      account_label: '401k',
      as_of: '2026-12-15',
      holdings: [
        { name: 'FXAIX', symbol: 'fxaix', market_value: 12000, quantity: 50 },
        { name: '', market_value: 0 },
      ],
    });
    expect(draft.holdings).toHaveLength(1);
    expect(draft.holdings[0].symbol).toBe('FXAIX');
    expect(draft.holdings_sum).toBe(12000);
  });

  it('flags a statement that does not add up to the balance', () => {
    expect(statementBalanceMismatch(8000, 12000)).toBe(true);
    expect(statementBalanceMismatch(11800, 12000)).toBe(false);
  });
});
