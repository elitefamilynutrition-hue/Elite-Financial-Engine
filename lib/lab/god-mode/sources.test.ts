import { describe, expect, it } from 'vitest';
import { resolveEmployeeYtd, resolveEmployerMatch } from '@/lib/lab/god-mode/sources';
import { bucketForHolding } from '@/lib/lab/god-mode/engine';

describe('Investment Engine contribution sources', () => {
  it('never treats a silent paystub as employer match', () => {
    const match = resolveEmployerMatch({
      statementMatch: null,
      statementAsOf: null,
      institutionMatch: 0,
      institutionAsOf: null,
    });
    expect(match.amount).toBeNull();
    expect(match.source).toBe('none');
  });

  it('prefers the 401(k) statement over Settings and ignores stub match', () => {
    const employee = resolveEmployeeYtd({
      statementEmployee: 19739.24,
      statementAsOf: '2026-12-29',
      institutionEmployee: 18000,
      institutionAsOf: '2026-12-01',
      stubEmployee: 18922,
      stubPayDate: '2026-12-04',
    });
    const match = resolveEmployerMatch({
      statementMatch: 2645.34,
      statementAsOf: '2026-12-29',
      institutionMatch: 1000,
      institutionAsOf: '2026-12-01',
    });
    expect(employee.source).toBe('statement');
    expect(employee.amount).toBeCloseTo(19739.24, 2);
    expect(match.amount).toBeCloseTo(2645.34, 2);
  });

  it('classifies PIMCO Total Return as bonds', () => {
    expect(bucketForHolding(null, 'Pimco Total RTN N')).toBe('bonds');
  });
});
