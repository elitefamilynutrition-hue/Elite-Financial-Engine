-- Track paid-off manual liabilities and the monthly cash flow freed up when cleared
ALTER TABLE public.manual_accounts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS paid_off_at timestamptz,
  ADD COLUMN IF NOT EXISTS freed_monthly_cashflow numeric;
