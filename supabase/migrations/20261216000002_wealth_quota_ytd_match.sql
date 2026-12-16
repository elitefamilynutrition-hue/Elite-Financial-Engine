-- Wealth Quota parity: employer match + institution / paystub YTD fields.
-- Initial schema dump truncated paystub_records mid-table; ensure runtime columns exist.

ALTER TABLE public.paystub_records
  ADD COLUMN IF NOT EXISTS hsa_contribution numeric NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS employer_401k_match numeric NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS healthcare_premiums numeric NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS other_deductions numeric NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS ytd_employee_deferrals numeric,
  ADD COLUMN IF NOT EXISTS ytd_employer_match numeric,
  ADD COLUMN IF NOT EXISTS ytd_hsa numeric;

ALTER TABLE public.user_financial_profiles
  ADD COLUMN IF NOT EXISTS retirement_ytd_employee numeric,
  ADD COLUMN IF NOT EXISTS retirement_ytd_employer numeric,
  ADD COLUMN IF NOT EXISTS retirement_ytd_hsa numeric,
  ADD COLUMN IF NOT EXISTS retirement_ytd_as_of date,
  ADD COLUMN IF NOT EXISTS retirement_ytd_source text;

COMMENT ON COLUMN public.paystub_records.employer_401k_match IS
  'Employer 401(k) match for this pay period (counts toward Wealth Quota).';
COMMENT ON COLUMN public.user_financial_profiles.retirement_ytd_employee IS
  'Calendar YTD employee deferrals from Fidelity/Vanguard/etc for Wealth Quota parity.';
COMMENT ON COLUMN public.user_financial_profiles.retirement_ytd_employer IS
  'Calendar YTD employer match from institution for Wealth Quota parity.';
