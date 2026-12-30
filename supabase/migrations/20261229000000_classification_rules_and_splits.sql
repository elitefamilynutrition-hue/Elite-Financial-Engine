-- Learned merchant/person rules, richer spend categories, and partial reimbursements.

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS user_spend_category text;

COMMENT ON COLUMN public.transactions.user_spend_category IS
  'User-chosen spend category id (housing, utilities, daycare, dining, custom:Label, ...). Wins over Plaid PFC for burn buckets.';

CREATE TABLE IF NOT EXISTS public.classification_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  match_key text NOT NULL,
  match_kind text NOT NULL CHECK (match_kind IN ('merchant', 'person')),
  spend_category text,
  intent text CHECK (intent IS NULL OR intent IN ('survival', 'creep', 'offense', 'transfer')),
  applies_to_categories text[] NOT NULL DEFAULT '{}',
  created_from_tx_id uuid REFERENCES public.transactions (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, match_kind, match_key)
);

CREATE INDEX IF NOT EXISTS classification_rules_user_idx
  ON public.classification_rules (user_id);

ALTER TABLE public.classification_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS classification_rules_tenant ON public.classification_rules;
CREATE POLICY classification_rules_tenant
  ON public.classification_rules
  FOR ALL
  TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.classification_rules IS
  'Per-tenant merchant/person rules learned from ledger edits. Applied at read time ahead of Plaid.';

CREATE TABLE IF NOT EXISTS public.transaction_reimbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  outflow_tx_id uuid NOT NULL REFERENCES public.transactions (id) ON DELETE CASCADE,
  inflow_tx_id uuid NOT NULL REFERENCES public.transactions (id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, outflow_tx_id, inflow_tx_id)
);

CREATE INDEX IF NOT EXISTS transaction_reimbursements_user_idx
  ON public.transaction_reimbursements (user_id);
CREATE INDEX IF NOT EXISTS transaction_reimbursements_outflow_idx
  ON public.transaction_reimbursements (outflow_tx_id);
CREATE INDEX IF NOT EXISTS transaction_reimbursements_inflow_idx
  ON public.transaction_reimbursements (inflow_tx_id);

ALTER TABLE public.transaction_reimbursements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transaction_reimbursements_tenant ON public.transaction_reimbursements;
CREATE POLICY transaction_reimbursements_tenant
  ON public.transaction_reimbursements
  FOR ALL
  TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.transaction_reimbursements IS
  'Partial or full split reimbursements: inflow reduces the outflow without deleting the original expense.';
