import { describe, expect, it } from 'vitest';
import { getLens, GOD_MODE_LENSES, OPTIONS_CURRICULUM } from '@/lib/lab/god-mode-principles';

describe('god-mode principles', () => {
  it('exposes multiple lenses and options curriculum', () => {
    expect(GOD_MODE_LENSES.length).toBeGreaterThanOrEqual(5);
    expect(OPTIONS_CURRICULUM.length).toBeGreaterThanOrEqual(3);
    expect(getLens('buffett_quality').id).toBe('buffett_quality');
    expect(getLens('nope').id).toBe('balanced');
  });
});
