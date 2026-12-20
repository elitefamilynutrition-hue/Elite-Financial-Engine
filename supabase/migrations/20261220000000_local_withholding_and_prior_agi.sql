-- Track local/city withholding on paystubs and prior-year AGI for IRS safe-harbor 110% rule.

ALTER TABLE public.paystub_records
  ADD COLUMN IF NOT EXISTS local_tax_withheld numeric NOT NULL DEFAULT 0.00;

ALTER TABLE public.user_financial_profiles
  ADD COLUMN IF NOT EXISTS prior_year_agi numeric;

COMMENT ON COLUMN public.paystub_records.local_tax_withheld IS
  'City / local income tax withheld for this pay period.';
COMMENT ON COLUMN public.user_financial_profiles.prior_year_agi IS
  'Prior calendar year AGI (Form 1040 line 11) for IRS 100%/110% safe-harbor threshold.';
