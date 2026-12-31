import { describe, expect, it } from 'vitest';
import { parseFidelityStatementText } from '@/lib/lab/god-mode/fidelity-statement';

const NETBENEFITS = `
Amazon 401(k) Plan Retirement Savings Statement
Statement Period: 01/01/2026 to 12/29/2026
Ending Balance $275,847.48
Market Value of Your Account Statement Period: 01/01/2026 to 12/29/2026
CORE INVESTMENTS
Investment Shares as of
12/31/2025
Shares as of
12/29/2026
Stock $223,770.28 $262,404.58
International
VG IS TL Intl
Stk MK 194.977 283.309 $175.36 $186.01 $34,191.16 $52,698.29
Small Cap
VG MS
Smval Idx
Inst
423.073 991.457 $50.88 $56.68 $21,525.96 $56,195.79
Vang
Explorer
ADM
225.574 0.000 $106.69 $101.31 $24,066.49 $0.00
Large Cap
Vang Inst 500
Idx TR 199.822 437.241 $294.45 $321.66 $58,837.59 $140,642.95
Ssga Lg Cap
Growth 2,895.271 646.936 $20.72 $19.89 $59,990.02 $12,867.55
Bond $12,728.24 $13,442.90
Pimco Total
RTN N 645.937 849.741 $15.90 $15.82 $10,270.39 $13,442.90
Account Totals $236,498.52 $275,847.48
`;

const BROKERAGE = `
INVESTMENT REPORT
November 1, 2026 - November 30, 2026
Account # X90-000001
Account Value: $3.63
Holdings
CASH $0.80 3.630 $1.0000 $3.63 -
Total Holdings $3.63 $0.00
Activity
Account # X90-000001
Stock Plans
RESTRICTED STOCK UNITS - AMAZON RSU $38,293.52
Account # Z31-000002
Account Value: $59,146.07
Holdings
FIDELITY GOVERNMENT MONEY
MARKET (SPAXX)
-- 7-day yield: 3.63%
$0.40 0.400 $1.0000 $0.40 not applicable
CORE (BKLC)
$23,570.49 488.103 $46.7300 $22,809.05 $15,248.08
INDEX FUND (VXUS)
16,078.87 195.203 80.0800 15,631.85 11,244.02
VANGUARD WORLD FD INF TECH ETF
(VGT)
1,002.58 8.572 106.0800 909.31 754.85
VANGUARD REAL ESTATE ETF(VNQ) 3,700.86 39.396 95.1500 3,748.52 3,620.99
MARKET ETF (VTI)
15,893.53 42.774 361.0800 15,444.83 10,857.03
MRKT (BND)
$557.59 7.820 $71.3700 $558.11 $572.18
Account # Z31-000002
Holdings
LUCID GROUP INC COM NEW(LCID) $48.32 16.000 $2.7500 $44.00 $496.79
Total Holdings $59,146.07 $42,793.94
`;

describe('Fidelity statement parser', () => {
  it('extracts current 401(k) funds and skips zero-value lines', () => {
    const draft = parseFidelityStatementText(NETBENEFITS, { role: '401k', balance: 275847 });
    expect(draft?.as_of).toBe('2026-12-29');
    expect(draft?.holdings.map((h) => h.name)).toEqual([
      'VG IS TL Intl Stk MK',
      'VG MS Smval Idx Inst',
      'Vang Inst 500 Idx TR',
      'Ssga Lg Cap Growth',
      'Pimco Total RTN N',
    ]);
    expect(draft?.holdings_sum).toBeCloseTo(275847.48, 1);
  });

  it('keeps only the long-term brokerage account and drops the cash TOD and RSUs', () => {
    const draft = parseFidelityStatementText(BROKERAGE, { role: 'long_term', balance: 59146 });
    expect(draft?.as_of).toBe('2026-11-30');
    expect(draft?.holdings.map((h) => h.symbol)).toEqual([
      'SPAXX',
      'BKLC',
      'VXUS',
      'VGT',
      'VNQ',
      'VTI',
      'BND',
      'LCID',
    ]);
    expect(draft?.holdings_sum).toBeCloseTo(59146.07, 1);
    expect(draft?.notes).toMatch(/Z31-000002/);
  });
});
