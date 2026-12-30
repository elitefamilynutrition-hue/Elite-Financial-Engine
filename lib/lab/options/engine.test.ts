import { describe, expect, it } from 'vitest';
import { evaluateAllSleeves } from '@/lib/lab/options/sleeves';
import { computeLearningScore, weekOverWeek } from '@/lib/lab/options/score';
import { assessGoLive } from '@/lib/lab/options/verdict';
import { enumerateDebitSpreads, type OptionQuote } from '@/lib/lab/options/spreads';
import { frictionBucket } from '@/lib/lab/options/config';

describe('sleeve friction cap', () => {
  it('rejects a 25k sleeve candidate on friction even when debit fits', () => {
    const evals = evaluateAllSleeves({
      debit_natural: 200,
      planned_risk: 61,
      stress_risk: 98,
      friction_pct: 0.145,
    });
    expect(evals.every((e) => e.eligible === false)).toBe(true);
    expect(evals.find((e) => e.sleeve_id === '25k')?.rejection_reasons.join(' ')).toMatch(/10%/);
  });
});

describe('learning score', () => {
  it('does not need PnL to compute a score', () => {
    const weekly = computeLearningScore({
      snapshotCount: 0,
      currentSnapshots: 0,
      staleOrMissingSnapshots: 0,
      observationCount: 6,
      primaryCases: 2,
      labeledCount: 0,
      pendingCount: 6,
      postmortemCount: 0,
      skipCount: 18,
      missingDataDays: 0,
      calendarVerified: false,
      closedPaperTrades: 0,
      processOverrides: 0,
    });
    expect(weekly.score).toBeGreaterThan(0);
    const wow = weekOverWeek(weekly, 30);
    expect(wow.narrative).toMatch(/PnL/);
  });
});

describe('go live verdict', () => {
  it('stays no-go / shadow with tiny unlabeled samples', () => {
    const result = assessGoLive({
      daysElapsed: 1,
      primaryCases: 2,
      labeledPrimary: 0,
      labelCoverage: 0,
      symbolsWithLabels: 0,
      naturalExpectancy: null,
      missingDataDays: 2,
      calendarVerified: false,
      staleCountedAsNoTrade: false,
      confidenceCalibrated: false,
    });
    expect(result.verdict).toBe('no_go');
    expect(result.evidence_confidence).toBeLessThan(95);
    expect(result.blockers.length).toBeGreaterThan(0);
  });
});

describe('spread enumeration', () => {
  it('records a structurally eligible bull call', () => {
    const quotes: OptionQuote[] = [
      {
        expiration: '2027-01-16',
        strike: 100,
        call_put: 'Call',
        bid: 6.0,
        ask: 6.2,
        vol: 0.4,
        delta: 0.55,
        gamma: 0.02,
        theta: -0.05,
        vega: 0.1,
      },
      {
        expiration: '2027-01-16',
        strike: 105,
        call_put: 'Call',
        bid: 3.4,
        ask: 3.6,
        vol: 0.41,
        delta: 0.32,
        gamma: 0.02,
        theta: -0.04,
        vega: 0.09,
      },
    ];
    const spreads = enumerateDebitSpreads(quotes, '2026-12-29');
    expect(spreads.length).toBeGreaterThan(0);
    expect(spreads[0].width).toBe(5);
    expect(frictionBucket(spreads[0].friction_pct)).toBeTruthy();
  });
});
