-- Track when an offline loan balance was last confirmed, monthly due-day
-- verification, and a short snooze so the prompt can wait until tomorrow.
ALTER TABLE public.manual_accounts
  ADD COLUMN IF NOT EXISTS balance_as_of timestamptz,
  ADD COLUMN IF NOT EXISTS last_payment_on date,
  ADD COLUMN IF NOT EXISTS last_verified_cycle text,
  ADD COLUMN IF NOT EXISTS last_matched_tx_id text,
  ADD COLUMN IF NOT EXISTS payment_prompt_snoozed_until date;

UPDATE public.manual_accounts
SET balance_as_of = COALESCE(balance_as_of, updated_at, created_at, now())
WHERE balance_as_of IS NULL;

COMMENT ON COLUMN public.manual_accounts.due_date_day IS
  'Day of month the installment is due (1-31). Used to prompt payment verification.';
COMMENT ON COLUMN public.manual_accounts.balance_as_of IS
  'When current_balance was last confirmed. Daily interest accrues from this timestamp.';
