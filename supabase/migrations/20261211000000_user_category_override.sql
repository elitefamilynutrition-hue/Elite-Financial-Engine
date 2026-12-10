-- User category reassignment for Category Burn ledger (survives Plaid sync).

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS user_category_override text;

COMMENT ON COLUMN public.transactions.user_category_override IS
  'User-chosen Plaid-style PFC code for burn bucketing. Wins over synced category; not overwritten by Plaid sync.';
