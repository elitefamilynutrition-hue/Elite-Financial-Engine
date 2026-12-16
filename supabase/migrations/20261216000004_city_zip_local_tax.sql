-- City / ZIP for local income-tax break-even estimates.

ALTER TABLE public.user_financial_profiles
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS postal_code text;

COMMENT ON COLUMN public.user_financial_profiles.city IS
  'City of residence for local wage-tax estimates (optional).';
COMMENT ON COLUMN public.user_financial_profiles.postal_code IS
  'US ZIP / postal code for locality matching (optional).';
