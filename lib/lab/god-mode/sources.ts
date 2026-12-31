import type { StatementPerformance } from '@/lib/lab/god-mode/statement';

export type ContributionSource = 'statement' | 'institution' | 'paystub' | 'plaid' | 'none';

export type ResolvedAmount = {
  amount: number | null;
  source: ContributionSource;
  as_of: string | null;
  label: string;
};

function positive(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function known(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function annualizeYtd(amount: number | null, asOf: string | null): number | null {
  if (amount == null || !(amount > 0)) return amount;
  const month = asOf && /^\d{4}-\d{2}/.test(asOf) ? Number(asOf.slice(5, 7)) : new Date().getMonth() + 1;
  if (!(month >= 1 && month <= 12)) return amount;
  return Math.round((amount / month) * 12);
}

export function resolveEmployeeYtd(input: {
  statementEmployee: number | null;
  statementAsOf: string | null;
  institutionEmployee: number | null;
  institutionAsOf: string | null;
  stubEmployee: number | null;
  stubPayDate: string | null;
}): ResolvedAmount {
  const statement = known(input.statementEmployee);
  if (statement != null) {
    return {
      amount: statement,
      source: 'statement',
      as_of: input.statementAsOf,
      label: `401(k) statement employee contributions${input.statementAsOf ? ` as of ${input.statementAsOf}` : ''}.`,
    };
  }
  const institution = positive(input.institutionEmployee);
  if (institution != null) {
    return {
      amount: institution,
      source: 'institution',
      as_of: input.institutionAsOf,
      label: `Institution / Settings YTD employee deferrals${input.institutionAsOf ? ` as of ${input.institutionAsOf}` : ''}.`,
    };
  }
  const stub = known(input.stubEmployee);
  if (stub != null) {
    return {
      amount: stub,
      source: 'paystub',
      as_of: input.stubPayDate,
      label: `Paystub YTD employee deferrals${input.stubPayDate ? ` as of ${input.stubPayDate}` : ''}. Employer match is not on the stub.`,
    };
  }
  return {
    amount: null,
    source: 'none',
    as_of: null,
    label: 'Employee 401(k) contributions unavailable until a statement, Fidelity YTD, or paystub is saved.',
  };
}

export function resolveEmployerMatch(input: {
  statementMatch: number | null;
  statementAsOf: string | null;
  institutionMatch: number | null;
  institutionAsOf: string | null;
}): ResolvedAmount {
  const statement = known(input.statementMatch);
  if (statement != null) {
    return {
      amount: statement,
      source: 'statement',
      as_of: input.statementAsOf,
      label: `401(k) statement employer contributions${input.statementAsOf ? ` as of ${input.statementAsOf}` : ''}. Paystubs do not print match.`,
    };
  }
  const institution = positive(input.institutionMatch);
  if (institution != null) {
    return {
      amount: institution,
      source: 'institution',
      as_of: input.institutionAsOf,
      label: `Institution / Settings YTD employer match${input.institutionAsOf ? ` as of ${input.institutionAsOf}` : ''}. Paystubs do not print match.`,
    };
  }
  return {
    amount: null,
    source: 'none',
    as_of: null,
    label: 'Employer match is not on paystubs. Re-upload the 401(k) statement or enter Fidelity YTD match in Settings.',
  };
}

export function resolveLongTermDeposits(input: {
  performance: StatementPerformance | null;
  asOf: string | null;
  plaidAmount: number | null;
  plaidLabel: string;
}): ResolvedAmount {
  const ytd = known(input.performance?.deposits_ytd);
  if (ytd != null) {
    return {
      amount: ytd,
      source: 'statement',
      as_of: input.asOf,
      label: `Fidelity statement year-to-date deposits${input.asOf ? ` as of ${input.asOf}` : ''}.`,
    };
  }
  const period = known(input.performance?.deposits);
  if (period != null) {
    return {
      amount: period,
      source: 'statement',
      as_of: input.asOf,
      label: `Fidelity statement deposits for the statement period${input.asOf ? ` as of ${input.asOf}` : ''}.`,
    };
  }
  if (input.plaidAmount != null) {
    return {
      amount: input.plaidAmount,
      source: 'plaid',
      as_of: null,
      label: input.plaidLabel,
    };
  }
  return {
    amount: null,
    source: 'none',
    as_of: null,
    label: 'Long-term deposits unavailable until the Fidelity brokerage statement is confirmed.',
  };
}
