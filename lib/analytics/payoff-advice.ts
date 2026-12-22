/**
 * Freed cash-flow deployment engine for paid-off liabilities (e.g., paid off a
 * $350/mo motorcycle loan → redirect toward highest-APR debt, emergency floor,
 * or long-term compounding).
 */

export interface ActiveDebtItem {
  id: string;
  account_name: string;
  current_balance: number;
  interest_rate: number; // APR %, e.g. 6.9
  minimum_payment: number;
}

export interface PaidOffDebtItem {
  id: string;
  account_name: string;
  freed_monthly_cashflow: number;
  paid_off_at?: string | null;
}

export interface LoanSimulation {
  solvable: boolean;
  months: number;
  total_interest: number;
}

export interface PayoffRecommendation {
  kind: 'debt_avalanche' | 'emergency_floor' | 'invest_compound';
  title: string;
  detail: string;
  target_account_name?: string;
  months_saved?: number;
  years_saved?: number;
  interest_saved?: number;
  projected_future_value?: number;
}

export interface PayoffAdviceResult {
  total_freed_monthly: number;
  total_freed_annual: number;
  paid_off_count: number;
  paid_off_names: string[];
  primary: PayoffRecommendation | null;
  alternatives: PayoffRecommendation[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtMoney(n: number): string {
  return `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
}

/**
 * Standard fixed-payment monthly amortization simulation (capped at 600 months / 50 yrs).
 */
export function simulateLoanPayoff(
  balance: number,
  aprPct: number,
  monthlyPayment: number
): LoanSimulation {
  const startBal = Number(balance || 0);
  const payment = Number(monthlyPayment || 0);
  const monthlyRate = Math.max(0, Number(aprPct || 0)) / 100 / 12;

  if (startBal <= 0) {
    return { solvable: true, months: 0, total_interest: 0 };
  }
  if (payment <= 0 || (monthlyRate > 0 && startBal * monthlyRate >= payment)) {
    return { solvable: false, months: 600, total_interest: 0 };
  }

  let bal = startBal;
  let months = 0;
  let totalInterest = 0;

  while (bal > 0.01 && months < 600) {
    const interest = bal * monthlyRate;
    const principal = Math.min(bal, payment - interest);
    bal -= principal;
    totalInterest += interest;
    months += 1;
  }

  return {
    solvable: bal <= 0.01,
    months,
    total_interest: round2(totalInterest),
  };
}

/** Future value of a monthly annuity compounded monthly. */
export function futureValueMonthly(
  monthlyContribution: number,
  annualReturnPct: number,
  years: number
): number {
  if (monthlyContribution <= 0 || years <= 0) return 0;
  const n = Math.round(years * 12);
  const r = annualReturnPct / 100 / 12;
  if (r <= 0) return round2(monthlyContribution * n);
  return round2(monthlyContribution * ((Math.pow(1 + r, n) - 1) / r));
}

export function computePayoffAdvice(input: {
  paidOffAccounts: PaidOffDebtItem[];
  activeDebts: ActiveDebtItem[];
  liquidCapital: number;
  survivalFloor: number;
  wealthQuotaRemainingMonthly?: number;
  yearsToRetirement?: number;
  expectedReturnPct?: number;
}): PayoffAdviceResult {
  const paidOff = input.paidOffAccounts.filter(
    (a) => Number(a.freed_monthly_cashflow || 0) > 0
  );
  const totalFreedMonthly = round2(
    paidOff.reduce((sum, a) => sum + Number(a.freed_monthly_cashflow || 0), 0)
  );
  const totalFreedAnnual = round2(totalFreedMonthly * 12);

  if (totalFreedMonthly <= 0) {
    return {
      total_freed_monthly: 0,
      total_freed_annual: 0,
      paid_off_count: paidOff.length,
      paid_off_names: paidOff.map((p) => p.account_name),
      primary: null,
      alternatives: [],
    };
  }

  const recommendations: PayoffRecommendation[] = [];

  // 1. Emergency floor gap check (highest safety priority if unfunded)
  const floorGap = Math.max(0, Number(input.survivalFloor || 0) - Number(input.liquidCapital || 0));
  if (floorGap > 0) {
    const monthsToClose = Math.max(1, Math.ceil(floorGap / totalFreedMonthly));
    recommendations.push({
      kind: 'emergency_floor',
      title: `Close your ${fmtMoney(floorGap)} emergency floor gap in ~${monthsToClose} mo`,
      detail: `Routing your freed ${fmtMoney(totalFreedMonthly)}/mo to liquid cash finishes your Survival Floor target without cutting lifestyle spend.`,
      months_saved: monthsToClose,
    });
  }

  // 2. Debt avalanche against highest-APR remaining active debt
  const eligibleDebts = input.activeDebts
    .filter((d) => Number(d.current_balance || 0) > 0)
    .sort((a, b) => {
      if (b.interest_rate !== a.interest_rate) return b.interest_rate - a.interest_rate;
      return a.current_balance - b.current_balance;
    });

  if (eligibleDebts.length > 0) {
    const target = eligibleDebts[0];
    const minPay =
      Number(target.minimum_payment || 0) > 0
        ? Number(target.minimum_payment)
        : Math.max(25, round2(target.current_balance * 0.03));

    const baseline = simulateLoanPayoff(target.current_balance, target.interest_rate, minPay);
    const boosted = simulateLoanPayoff(
      target.current_balance,
      target.interest_rate,
      minPay + totalFreedMonthly
    );

    if (boosted.solvable) {
      const monthsSaved = baseline.solvable
        ? Math.max(0, baseline.months - boosted.months)
        : boosted.months;
      const yearsSaved = round2(monthsSaved / 12);
      const interestSaved = baseline.solvable
        ? round2(Math.max(0, baseline.total_interest - boosted.total_interest))
        : 0;

      const timeText =
        monthsSaved >= 12
          ? `${yearsSaved.toFixed(1)} years (${monthsSaved} months)`
          : `${monthsSaved} month${monthsSaved === 1 ? '' : 's'}`;

      recommendations.push({
        kind: 'debt_avalanche',
        target_account_name: target.account_name,
        months_saved: monthsSaved,
        years_saved: yearsSaved,
        interest_saved: interestSaved,
        title: baseline.solvable
          ? `Put ${fmtMoney(totalFreedMonthly)}/mo toward ${target.account_name} — cut payoff by ${timeText}`
          : `Put ${fmtMoney(totalFreedMonthly)}/mo toward ${target.account_name} — pay it off in ${boosted.months} months`,
        detail: baseline.solvable
          ? `At ${target.interest_rate.toFixed(2)}% APR, stacking your freed ${fmtMoney(totalFreedMonthly)}/mo onto the ${fmtMoney(minPay)}/mo minimum saves ~${fmtMoney(interestSaved)} in interest and clears it in ${boosted.months} months instead of ${baseline.months}.`
          : `At ${target.interest_rate.toFixed(2)}% APR, adding ${fmtMoney(totalFreedMonthly)}/mo overcomes interest drag and clears the ${fmtMoney(target.current_balance)} balance in ${boosted.months} months.`,
      });
    }
  }

  // 3. Long-term compounding / Wealth Quota deployment
  const years = Math.max(1, Math.min(40, Math.round(input.yearsToRetirement || 20)));
  const retPct = Number(input.expectedReturnPct || 8);
  const fv = futureValueMonthly(totalFreedMonthly, retPct, years);
  const quotaRem = Number(input.wealthQuotaRemainingMonthly || 0);

  recommendations.push({
    kind: 'invest_compound',
    projected_future_value: fv,
    title:
      quotaRem > 0
        ? `Deploy ${fmtMoney(totalFreedMonthly)}/mo toward your 20% Wealth Quota`
        : `Invest ${fmtMoney(totalFreedMonthly)}/mo — projects ~${fmtMoney(fv)} in ${years} yrs`,
    detail:
      quotaRem > 0
        ? `Covers ${Math.min(100, Math.round((totalFreedMonthly / quotaRem) * 100))}% of your remaining monthly wealth target (${fmtMoney(quotaRem)}/mo). Compounded at ${retPct}% over ${years} years, ${fmtMoney(totalFreedMonthly)}/mo grows to ~${fmtMoney(fv)}.`
        : `Your freed ${fmtMoney(totalFreedAnnual)}/yr compounded at ${retPct}% over ${years} years adds ~${fmtMoney(fv)} to your net worth.`,
  });

  // Prioritize: high-APR debt (>= 6%) beats emergency floor only when floor is funded;
  // if floor is funded, debt avalanche wins; else emergency floor is primary unless debt APR >= 12%.
  recommendations.sort((a, b) => {
    const score = (r: PayoffRecommendation): number => {
      if (r.kind === 'debt_avalanche') {
        const topApr = eligibleDebts[0]?.interest_rate ?? 0;
        if (floorGap <= 0 || topApr >= 12) return 3;
        return 2;
      }
      if (r.kind === 'emergency_floor') return floorGap > 0 ? 3 : 0;
      return 1;
    };
    return score(b) - score(a);
  });

  return {
    total_freed_monthly: totalFreedMonthly,
    total_freed_annual: totalFreedAnnual,
    paid_off_count: paidOff.length,
    paid_off_names: paidOff.map((p) => p.account_name),
    primary: recommendations[0] ?? null,
    alternatives: recommendations.slice(1),
  };
}
