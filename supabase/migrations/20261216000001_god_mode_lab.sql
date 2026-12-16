-- Operator Lab GOD MODE: holdings book + briefs + scored forecasts.
-- Lab-only app layer; not part of public ECE Command Center.

CREATE TABLE IF NOT EXISTS public.investment_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  plaid_item_id text NOT NULL,
  account_id text NOT NULL,
  security_id text,
  symbol text,
  name text,
  quantity numeric,
  institution_price numeric,
  institution_value numeric,
  cost_basis numeric,
  iso_currency_code text,
  security_type text,
  close_price numeric,
  synced_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, account_id, security_id)
);

CREATE INDEX IF NOT EXISTS investment_holdings_user_idx
  ON public.investment_holdings (user_id);

ALTER TABLE public.investment_holdings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS investment_holdings_tenant ON public.investment_holdings;
CREATE POLICY investment_holdings_tenant
  ON public.investment_holdings
  FOR ALL TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.god_mode_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  lens text NOT NULL DEFAULT 'balanced',
  focus_symbol text,
  engine text NOT NULL DEFAULT 'gemini',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS god_mode_briefs_user_idx
  ON public.god_mode_briefs (user_id, created_at DESC);

ALTER TABLE public.god_mode_briefs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS god_mode_briefs_tenant ON public.god_mode_briefs;
CREATE POLICY god_mode_briefs_tenant
  ON public.god_mode_briefs
  FOR ALL TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.god_mode_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  brief_id uuid REFERENCES public.god_mode_briefs (id) ON DELETE SET NULL,
  symbol text NOT NULL,
  horizon text NOT NULL DEFAULT '30d',
  direction text NOT NULL CHECK (direction IN ('bull', 'base', 'bear', 'volatile')),
  thesis text NOT NULL DEFAULT '',
  catalysts jsonb NOT NULL DEFAULT '[]'::jsonb,
  risks jsonb NOT NULL DEFAULT '[]'::jsonb,
  invalidation text NOT NULL DEFAULT '',
  confidence numeric,
  lens text NOT NULL DEFAULT 'balanced',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'graded')),
  grade text CHECK (grade IS NULL OR grade IN ('hit', 'miss', 'partial', 'skipped')),
  grade_notes text,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS god_mode_forecasts_user_idx
  ON public.god_mode_forecasts (user_id, created_at DESC);

ALTER TABLE public.god_mode_forecasts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS god_mode_forecasts_tenant ON public.god_mode_forecasts;
CREATE POLICY god_mode_forecasts_tenant
  ON public.god_mode_forecasts
  FOR ALL TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.god_mode_policy (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Lab 60/40',
  equity_pct numeric NOT NULL DEFAULT 60,
  bonds_pct numeric NOT NULL DEFAULT 30,
  cash_pct numeric NOT NULL DEFAULT 5,
  other_pct numeric NOT NULL DEFAULT 5,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.god_mode_policy ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS god_mode_policy_tenant ON public.god_mode_policy;
CREATE POLICY god_mode_policy_tenant
  ON public.god_mode_policy
  FOR ALL TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
