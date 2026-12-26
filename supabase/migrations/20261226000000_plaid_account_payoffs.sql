-- Mark linked Plaid loans/credit lines paid off without waiting for the bank to drop the account.
ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS paid_off_at timestamptz,
  ADD COLUMN IF NOT EXISTS freed_monthly_cashflow numeric;

COMMENT ON COLUMN public.financial_accounts.status IS
  'active | paid_off. paid_off omits the linked loan from NW and the Active Balance Sheet even if Plaid still reports it.';
