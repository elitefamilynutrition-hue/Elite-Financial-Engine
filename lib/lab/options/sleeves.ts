import { OPTIONS_SLEEVES, type SleeveId, type SleeveRules } from '@/lib/lab/options/config';

export type SleeveEvalInput = {
  debit_natural: number | null;
  planned_risk: number | null;
  stress_risk: number | null;
  friction_pct: number | null;
};

export type SleeveEvaluation = {
  sleeve_id: SleeveId;
  eligible: boolean;
  rejection_reasons: string[];
};

export function evaluateSleeve(input: SleeveEvalInput, sleeve: SleeveRules): SleeveEvaluation {
  const reasons: string[] = [];
  const debit = Number(input.debit_natural || 0);
  const planned = Number(input.planned_risk || 0);
  const stress = Number(input.stress_risk || 0);
  const friction = input.friction_pct;

  if (!(debit > 0)) reasons.push(`${sleeve.id} sleeve: missing natural debit`);
  if (debit > sleeve.debit_cap) {
    reasons.push(`${sleeve.id} sleeve: debit $${debit.toFixed(0)} exceeds cap $${sleeve.debit_cap}`);
  }
  if (planned > sleeve.planned_risk_cap) {
    reasons.push(
      `${sleeve.id} sleeve: planned risk $${planned.toFixed(0)} > cap $${sleeve.planned_risk_cap} (stop inside noise or size too big)`
    );
  }
  if (stress > sleeve.stress_risk_cap) {
    reasons.push(
      `${sleeve.id} sleeve: stress loss $${stress.toFixed(0)} > cap $${sleeve.stress_risk_cap}`
    );
  }
  if (friction == null) {
    reasons.push(`${sleeve.id} sleeve: friction unknown`);
  } else if (friction > sleeve.max_friction_pct_of_debit) {
    reasons.push(
      `${sleeve.id} sleeve: round-trip friction ${(friction * 100).toFixed(1)}% of debit exceeds 10%`
    );
  }

  return {
    sleeve_id: sleeve.id,
    eligible: reasons.length === 0,
    rejection_reasons: reasons,
  };
}

export function evaluateAllSleeves(input: SleeveEvalInput): SleeveEvaluation[] {
  return OPTIONS_SLEEVES.map((sleeve) => evaluateSleeve(input, sleeve));
}
