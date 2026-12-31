-- Statement performance for Investment Engine: match, contributions, return, cost basis.

ALTER TABLE public.lab_statement_holdings
  ADD COLUMN IF NOT EXISTS cost_basis numeric;

CREATE TABLE IF NOT EXISTS public.lab_statement_performance (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts (id) ON DELETE CASCADE,
  as_of date,
  beginning_value numeric,
  ending_value numeric,
  employee_contributions numeric,
  employer_contributions numeric,
  deposits numeric,
  deposits_ytd numeric,
  withdrawals numeric,
  market_change numeric,
  market_change_ytd numeric,
  personal_return_pct numeric,
  cost_basis numeric,
  unrealized_gain numeric,
  dividends numeric,
  vested_balance numeric,
  period_label text,
  source text NOT NULL DEFAULT 'statement',
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, financial_account_id)
);

CREATE INDEX IF NOT EXISTS lab_statement_performance_user_idx
  ON public.lab_statement_performance (user_id);

ALTER TABLE public.lab_statement_performance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_statement_performance_tenant ON public.lab_statement_performance;
CREATE POLICY lab_statement_performance_tenant
  ON public.lab_statement_performance FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.lab_statement_performance IS
  'Confirmed Fidelity statement summary: contributions, match, deposits, return, and cost basis. Advisory only.';
