-- Ground Tax Break-Even in actual calendar YTD gross, pre-tax deductions, and tax withholding
-- printed on the user's paystub, rather than extrapolating from a single pay period.
ALTER TABLE public.paystub_records
  ADD COLUMN IF NOT EXISTS ytd_gross_pay numeric,
  ADD COLUMN IF NOT EXISTS ytd_federal_tax_withheld numeric,
  ADD COLUMN IF NOT EXISTS ytd_state_tax_withheld numeric,
  ADD COLUMN IF NOT EXISTS ytd_local_tax_withheld numeric,
  ADD COLUMN IF NOT EXISTS ytd_pre_tax_401k numeric,
  ADD COLUMN IF NOT EXISTS ytd_healthcare_premiums numeric;
