export const OPTIONS_EXPERIMENT_ID = 'sleeve_v1_friction10';
export const OPTIONS_PILOT_START = '2026-12-29';
export const OPTIONS_PILOT_END = '2027-03-29';
export const OPTIONS_UNIVERSE = ['NVDA', 'AMD', 'AVGO', 'MU'] as const;
export const OPTIONS_CONTEXT = ['XLK', 'SPY'] as const;
export const OPTIONS_UNSUPPORTED = ['QQQ'] as const;
export const OPTIONS_TOP_PER_SYMBOL_DAY = 12;
export const OPTIONS_FRICTION_CAP = 0.1;
export const OPTIONS_MIN_DTE = 14;
export const OPTIONS_MAX_DTE = 45;
export const OPTIONS_MIN_WIDTH = 2;
export const OPTIONS_MAX_WIDTH = 5;
export const OPTIONS_MIN_UNDERLYING = 50;
export const OPTIONS_COMMISSION = 0.65;
export const OPTIONS_FEES = 0.05;
export const OPTIONS_DOLTHUB_TIMEOUT_MS = 75_000;
export const OPTIONS_DOLTHUB_ATTEMPTS = 3;

export type SleeveId = '5k' | '10k' | '25k';

export type SleeveRules = {
  id: SleeveId;
  capital: number;
  debit_cap: number;
  planned_risk_cap: number;
  stress_risk_cap: number;
  daily_loss_halt: number;
  max_friction_pct_of_debit: number;
  max_open_positions: number;
  max_new_trades_per_day: number;
};

export const OPTIONS_SLEEVES: SleeveRules[] = [
  {
    id: '5k',
    capital: 5000,
    debit_cap: 150,
    planned_risk_cap: 50,
    stress_risk_cap: 100,
    daily_loss_halt: 100,
    max_friction_pct_of_debit: OPTIONS_FRICTION_CAP,
    max_open_positions: 1,
    max_new_trades_per_day: 1,
  },
  {
    id: '10k',
    capital: 10000,
    debit_cap: 250,
    planned_risk_cap: 100,
    stress_risk_cap: 200,
    daily_loss_halt: 200,
    max_friction_pct_of_debit: OPTIONS_FRICTION_CAP,
    max_open_positions: 1,
    max_new_trades_per_day: 1,
  },
  {
    id: '25k',
    capital: 25000,
    debit_cap: 500,
    planned_risk_cap: 250,
    stress_risk_cap: 500,
    daily_loss_halt: 500,
    max_friction_pct_of_debit: OPTIONS_FRICTION_CAP,
    max_open_positions: 1,
    max_new_trades_per_day: 1,
  },
];

export function frictionBucket(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return 'unknown';
  if (pct <= 0.05) return 'lte_5pct';
  if (pct <= 0.1) return '5_10pct';
  if (pct <= 0.15) return '10_15pct';
  return 'gt_15pct';
}

export function nyDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function previousNySession(from = new Date()): string {
  const cursor = new Date(from.getTime());
  for (let i = 0; i < 8; i += 1) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const ny = nyDateString(cursor);
    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
    }).format(cursor);
    if (weekday !== 'Sat' && weekday !== 'Sun') return ny;
  }
  return nyDateString(from);
}
