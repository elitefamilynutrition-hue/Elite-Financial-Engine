export type VerdictInputs = {
  daysElapsed: number;
  primaryCases: number;
  labeledPrimary: number;
  labelCoverage: number;
  symbolsWithLabels: number;
  naturalExpectancy: number | null;
  missingDataDays: number;
  calendarVerified: boolean;
  staleCountedAsNoTrade: boolean;
  confidenceCalibrated: boolean;
};

export type AssessmentVerdict = {
  verdict: 'no_go' | 'stay_shadow' | 'discuss_tiny_live';
  evidence_confidence: number;
  blockers: string[];
  recommendations: string[];
};

export function assessGoLive(input: VerdictInputs): AssessmentVerdict {
  const blockers: string[] = [];
  const recommendations: string[] = [];

  if (input.labeledPrimary < 80) {
    blockers.push(
      `Only ${input.labeledPrimary} labeled primary cases; need about 80–100 independent labeled cases before expectancy claims.`
    );
    recommendations.push('Keep scanning and labeling primary cases. Do not treat overlapping candidates as extra evidence.');
  }
  if (input.labelCoverage < 0.7) {
    blockers.push(
      `Label coverage is ${(input.labelCoverage * 100).toFixed(0)}%; target is above 70% with pending/no-quote states disclosed.`
    );
    recommendations.push('Backfill counterfactual labels from future EOD quotes. Leave missing quotes pending.');
  }
  if (input.symbolsWithLabels < 3) {
    blockers.push('Labeled outcomes are concentrated in too few symbols. NVDA-only labels cannot support a sector specialist.');
    recommendations.push('Collect labeled AMD, AVGO, and MU primary cases, not only NVDA.');
  }
  if (input.naturalExpectancy == null) {
    blockers.push('No completed natural-fill expectancy yet.');
    recommendations.push('Wait for counterfactual labels. $0 paper PnL with zero fills is not a result.');
  } else if (input.naturalExpectancy <= 0) {
    blockers.push(
      `After-cost natural-fill expectancy is ${input.naturalExpectancy.toFixed(2)} per trade. Negative or zero expectancy kills live capital.`
    );
  }
  if (!input.calendarVerified) {
    blockers.push('Earnings/macro/ex-dividend calendar is unverified.');
    recommendations.push('Populate a point-in-time event calendar before any live discussion.');
  }
  if (input.missingDataDays > 0) {
    recommendations.push('Keep missing-data days out of no-trade statistics and disclose them in the weekly report.');
  }
  if (input.staleCountedAsNoTrade) {
    blockers.push('Stale data was treated as a no-trade. That invalidates the session.');
  }
  if (!input.confidenceCalibrated) {
    blockers.push('Heuristic confidence is uncalibrated and was anti-predictive in replay. It cannot size or promote the system.');
    recommendations.push('Do not use model confidence as a go-live gate. Use labeled evidence instead.');
  }
  if (input.daysElapsed < 90) {
    recommendations.push(
      `Pilot day ${input.daysElapsed} of 90. Monthly reviews stay No-Go unless every evidence gate is actually met.`
    );
  }

  recommendations.push(
    'A 95% evidence bar is appropriate for real money and will usually fail after 90 paper days. That is the intended outcome until proof exists.'
  );
  recommendations.push(
    'Paid intraday data and live validation stay off until data-integrity, friction, replay-holdout, and shadow gates pass and you separately approve a tiny size.'
  );

  let evidence = 8;
  evidence += Math.min(25, input.labeledPrimary * 0.25);
  evidence += Math.min(15, input.labelCoverage * 15);
  evidence += input.symbolsWithLabels >= 3 ? 10 : input.symbolsWithLabels * 2;
  evidence += input.calendarVerified ? 8 : 0;
  evidence += input.naturalExpectancy != null && input.naturalExpectancy > 0 ? 10 : 0;
  evidence += input.confidenceCalibrated ? 8 : 0;
  evidence = Math.max(0, Math.min(94, Math.round(evidence)));

  const discuss =
    blockers.length === 0 &&
    input.daysElapsed >= 90 &&
    evidence >= 95 &&
    (input.naturalExpectancy || 0) > 0;

  return {
    verdict: discuss ? 'discuss_tiny_live' : input.daysElapsed >= 28 ? 'stay_shadow' : 'no_go',
    evidence_confidence: discuss ? 95 : evidence,
    blockers,
    recommendations,
  };
}
