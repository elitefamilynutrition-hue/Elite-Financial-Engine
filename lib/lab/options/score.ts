export type ScoreInputs = {
  snapshotCount: number;
  currentSnapshots: number;
  staleOrMissingSnapshots: number;
  observationCount: number;
  primaryCases: number;
  labeledCount: number;
  pendingCount: number;
  postmortemCount: number;
  skipCount: number;
  missingDataDays: number;
  calendarVerified: boolean;
  closedPaperTrades: number;
  processOverrides: number;
};

export type ScoreComponent = {
  id: string;
  label: string;
  score: number;
  max: number;
  note: string;
};

export type WeeklyScore = {
  score: number;
  components: ScoreComponent[];
};

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

export function computeLearningScore(input: ScoreInputs): WeeklyScore {
  const freshnessDenom = Math.max(1, input.snapshotCount);
  const freshness = clamp((input.currentSnapshots / freshnessDenom) * 20, 0, 20);
  const labeledDenom = Math.max(1, input.observationCount);
  const coverage = clamp((input.labeledCount / labeledDenom) * 20, 0, 20);
  const sample = clamp(Math.min(input.primaryCases, 20) * 0.75, 0, 15);
  const process = clamp(
    15 -
      input.processOverrides * 5 -
      (input.observationCount > 0 && input.skipCount === 0 ? 4 : 0),
    0,
    15
  );
  const honesty = input.calendarVerified ? 10 : 4;
  const missingPenalty = clamp(10 - input.missingDataDays * 2 - input.staleOrMissingSnapshots, 0, 10);
  const postmortems =
    input.closedPaperTrades === 0
      ? 10
      : clamp((input.postmortemCount / Math.max(1, input.closedPaperTrades)) * 10, 0, 10);

  const components: ScoreComponent[] = [
    {
      id: 'data_integrity',
      label: 'Data integrity',
      score: round1(freshness),
      max: 20,
      note: `${input.currentSnapshots}/${input.snapshotCount} snapshots current`,
    },
    {
      id: 'label_coverage',
      label: 'Label coverage',
      score: round1(coverage),
      max: 20,
      note: `${input.labeledCount} labeled / ${input.pendingCount} pending of ${input.observationCount} observations`,
    },
    {
      id: 'sample_honesty',
      label: 'Independent sample',
      score: round1(sample),
      max: 15,
      note: `${input.primaryCases} primary cases (candidate rows are not independent)`,
    },
    {
      id: 'process',
      label: 'Process discipline',
      score: round1(process),
      max: 15,
      note:
        input.skipCount > 0
          ? `${input.skipCount} logged skips; abstention is counted`
          : 'No skips logged yet',
    },
    {
      id: 'event_calendar',
      label: 'Event calendar',
      score: honesty,
      max: 10,
      note: input.calendarVerified ? 'Calendar verified' : 'Earnings/macro calendar unverified',
    },
    {
      id: 'missing_data',
      label: 'Missing-data handling',
      score: round1(missingPenalty),
      max: 10,
      note:
        input.missingDataDays > 0
          ? `${input.missingDataDays} missing-data days disclosed`
          : 'No missing-data days recorded',
    },
    {
      id: 'postmortems',
      label: 'Postmortems',
      score: round1(postmortems),
      max: 10,
      note:
        input.closedPaperTrades === 0
          ? 'No closed paper trades; postmortems not yet due'
          : `${input.postmortemCount}/${input.closedPaperTrades} closed trades reviewed`,
    },
  ];

  const score = round1(components.reduce((sum, c) => sum + c.score, 0));
  return { score, components };
}

export function weekOverWeek(
  current: WeeklyScore,
  priorScore: number | null
): {
  prior_score: number | null;
  wow_delta: number | null;
  direction: 'up' | 'down' | 'unchanged';
  drivers: string[];
  narrative: string;
} {
  if (priorScore == null) {
    return {
      prior_score: null,
      wow_delta: null,
      direction: 'unchanged',
      drivers: ['First recorded weekly score; no prior week to compare.'],
      narrative: `Learning score ${current.score.toFixed(1)}. Paper PnL does not move this score.`,
    };
  }
  const delta = round1(current.score - priorScore);
  const direction = delta > 0.2 ? 'up' : delta < -0.2 ? 'down' : 'unchanged';
  const weakest = [...current.components].sort((a, b) => a.score / a.max - b.score / b.max)[0];
  const strongest = [...current.components].sort((a, b) => b.score / b.max - a.score / a.max)[0];
  const drivers = [
    direction === 'up'
      ? `Score rose ${delta.toFixed(1)} because ${strongest.label.toLowerCase()} improved (${strongest.note}).`
      : direction === 'down'
        ? `Score fell ${Math.abs(delta).toFixed(1)} with ${weakest.label.toLowerCase()} as the weakest piece (${weakest.note}).`
        : `Score stayed near ${current.score.toFixed(1)}. Weakest piece: ${weakest.label.toLowerCase()} (${weakest.note}).`,
    'PnL is excluded from the weekly score on purpose.',
  ];
  return {
    prior_score: priorScore,
    wow_delta: delta,
    direction,
    drivers,
    narrative: drivers.join(' '),
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
