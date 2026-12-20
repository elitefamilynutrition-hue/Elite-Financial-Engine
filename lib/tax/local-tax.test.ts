import { describe, expect, it } from 'vitest';
import { estimateLocalIncomeTax } from '@/lib/tax/local-tax';

describe('estimateLocalIncomeTax', () => {
  it('matches NYC by ZIP prefix with progressive brackets', () => {
    const r = estimateLocalIncomeTax({
      stateOfResidence: 'NY',
      postalCode: '10001',
      wageProxy: 100_000,
      filingStatus: 'Single',
    });
    expect(r.modeled).toBe(true);
    if (r.modeled) {
      expect(r.locality).toBe('New York City');
      // 12000*0.03078 + 13000*0.03762 + 25000*0.03819 + 50000*0.03876 = 3751.17
      expect(r.tax).toBeCloseTo(3_751.17, 1);
      expect(r.method).toBe('zip_prefix_progressive');
    }
  });

  it('matches Philadelphia by city alias', () => {
    const r = estimateLocalIncomeTax({
      stateOfResidence: 'PA',
      city: 'Philly',
      wageProxy: 80_000,
    });
    expect(r.modeled).toBe(true);
    if (r.modeled) {
      expect(r.locality).toBe('Philadelphia');
      expect(r.tax).toBeCloseTo(80_000 * 0.0375, 0);
    }
  });

  it('returns guidance when city/ZIP missing', () => {
    const r = estimateLocalIncomeTax({
      stateOfResidence: 'AZ',
      wageProxy: 100_000,
    });
    expect(r.modeled).toBe(false);
    if (!r.modeled) {
      expect(r.reason.toLowerCase()).toContain('city or zip');
    }
  });

  it('returns unmodeled for unknown locality', () => {
    const r = estimateLocalIncomeTax({
      stateOfResidence: 'AZ',
      city: 'Phoenix',
      postalCode: '85001',
      wageProxy: 100_000,
    });
    expect(r.modeled).toBe(false);
  });

  it('models Denver at 0% (no city wage tax)', () => {
    const r = estimateLocalIncomeTax({
      stateOfResidence: 'CO',
      city: 'Denver',
      postalCode: '80202',
      wageProxy: 120_000,
    });
    expect(r.modeled).toBe(true);
    if (r.modeled) {
      expect(r.tax).toBe(0);
    }
  });
});
