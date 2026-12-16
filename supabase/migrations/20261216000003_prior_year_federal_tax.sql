-- Prior-year federal income tax for safe-harbor underpayment coaching.

ALTER TABLE public.user_financial_profiles
  ADD COLUMN IF NOT EXISTS prior_year_federal_tax numeric;

COMMENT ON COLUMN public.user_financial_profiles.prior_year_federal_tax IS
  'Prior calendar year federal income tax (Form 1040 total tax) for safe-harbor estimates.';
