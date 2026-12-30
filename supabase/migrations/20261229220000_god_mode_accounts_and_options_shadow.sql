-- God Mode: 401(k) + Fidelity long-term books, with statement holdings when Plaid returns balance only.
-- Playground: 90-day options shadow-learning ledger. Hypothetical money only.

CREATE TABLE IF NOT EXISTS public.lab_account_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('401k', 'long_term', 'ignore')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, financial_account_id)
);

CREATE INDEX IF NOT EXISTS lab_account_roles_user_idx
  ON public.lab_account_roles (user_id);

ALTER TABLE public.lab_account_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_account_roles_tenant ON public.lab_account_roles;
CREATE POLICY lab_account_roles_tenant
  ON public.lab_account_roles FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.lab_statement_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts (id) ON DELETE CASCADE,
  file_name text,
  as_of date,
  account_label text,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('preview', 'confirmed')),
  holdings_sum numeric,
  notes text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS lab_statement_uploads_user_idx
  ON public.lab_statement_uploads (user_id, financial_account_id);

ALTER TABLE public.lab_statement_uploads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_statement_uploads_tenant ON public.lab_statement_uploads;
CREATE POLICY lab_statement_uploads_tenant
  ON public.lab_statement_uploads FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.lab_statement_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts (id) ON DELETE CASCADE,
  upload_id uuid REFERENCES public.lab_statement_uploads (id) ON DELETE CASCADE,
  symbol text,
  name text,
  quantity numeric,
  price numeric,
  market_value numeric NOT NULL DEFAULT 0,
  as_of date,
  source text NOT NULL DEFAULT 'statement',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS lab_statement_holdings_user_idx
  ON public.lab_statement_holdings (user_id, financial_account_id);

ALTER TABLE public.lab_statement_holdings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_statement_holdings_tenant ON public.lab_statement_holdings;
CREATE POLICY lab_statement_holdings_tenant
  ON public.lab_statement_holdings FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_pilot (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  started_on date NOT NULL DEFAULT '2026-12-29',
  ends_on date NOT NULL DEFAULT '2027-03-29',
  experiment_id text NOT NULL DEFAULT 'sleeve_v1_friction10',
  calendar_verified boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.options_pilot ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_pilot_tenant ON public.options_pilot;
CREATE POLICY options_pilot_tenant
  ON public.options_pilot FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_market_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  target_date date NOT NULL,
  snapshot_date date,
  status text NOT NULL CHECK (status IN ('current', 'stale', 'missing', 'future', 'unsupported')),
  source text NOT NULL DEFAULT 'dolthub_eod',
  fetched_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  cache_used boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 1,
  errors text,
  quote_quality text,
  delay_note text,
  spot_proxy numeric,
  spot_proxy_method text,
  contract_count integer NOT NULL DEFAULT 0,
  chain jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (user_id, symbol, target_date)
);

CREATE INDEX IF NOT EXISTS options_market_snapshots_user_idx
  ON public.options_market_snapshots (user_id, target_date DESC);

ALTER TABLE public.options_market_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_market_snapshots_tenant ON public.options_market_snapshots;
CREATE POLICY options_market_snapshots_tenant
  ON public.options_market_snapshots FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_candidate_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  snapshot_id uuid REFERENCES public.options_market_snapshots (id) ON DELETE SET NULL,
  decision_date date NOT NULL,
  symbol text NOT NULL,
  structure text NOT NULL CHECK (structure IN ('bull_call', 'bear_put')),
  expiry date,
  dte integer,
  long_strike numeric,
  short_strike numeric,
  width numeric,
  rank integer NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  debit_mid numeric,
  debit_natural numeric,
  entry_friction numeric,
  roundtrip_friction numeric,
  friction_pct numeric,
  friction_bucket text,
  planned_risk numeric,
  stress_risk numeric,
  absolute_risk numeric,
  max_profit numeric,
  breakeven_move numeric,
  atm_iv numeric,
  net_delta numeric,
  net_gamma numeric,
  net_theta numeric,
  net_vega numeric,
  trend_aligned boolean,
  score numeric,
  confidence numeric,
  process_grade text,
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  label_status text NOT NULL DEFAULT 'pending',
  legacy boolean NOT NULL DEFAULT false,
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS options_candidate_observations_user_idx
  ON public.options_candidate_observations (user_id, decision_date DESC);

ALTER TABLE public.options_candidate_observations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_candidate_observations_tenant ON public.options_candidate_observations;
CREATE POLICY options_candidate_observations_tenant
  ON public.options_candidate_observations FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_sleeve_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES public.options_candidate_observations (id) ON DELETE CASCADE,
  sleeve_id text NOT NULL CHECK (sleeve_id IN ('5k', '10k', '25k')),
  experiment_id text NOT NULL DEFAULT 'sleeve_v1_friction10',
  eligible boolean NOT NULL DEFAULT false,
  rejection_reasons text[] NOT NULL DEFAULT '{}',
  evaluated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, candidate_id, sleeve_id, experiment_id)
);

ALTER TABLE public.options_sleeve_evaluations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_sleeve_evaluations_tenant ON public.options_sleeve_evaluations;
CREATE POLICY options_sleeve_evaluations_tenant
  ON public.options_sleeve_evaluations FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_candidate_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES public.options_candidate_observations (id) ON DELETE CASCADE,
  label_status text NOT NULL DEFAULT 'pending',
  entry_date date,
  entry_debit_natural numeric,
  limit_fill boolean,
  pnl_3d numeric,
  pnl_5d numeric,
  pnl_10d numeric,
  mfe numeric,
  mae numeric,
  exit_pnl numeric,
  exit_reason text,
  exit_date date,
  days_held integer,
  win boolean,
  taxonomy text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, candidate_id)
);

ALTER TABLE public.options_candidate_outcomes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_candidate_outcomes_tenant ON public.options_candidate_outcomes;
CREATE POLICY options_candidate_outcomes_tenant
  ON public.options_candidate_outcomes FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_sleeve_state (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  sleeve_id text NOT NULL CHECK (sleeve_id IN ('5k', '10k', '25k')),
  capital numeric NOT NULL,
  hypothetical_cash numeric NOT NULL,
  realized_pnl numeric NOT NULL DEFAULT 0,
  open_positions integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, sleeve_id)
);

ALTER TABLE public.options_sleeve_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_sleeve_state_tenant ON public.options_sleeve_state;
CREATE POLICY options_sleeve_state_tenant
  ON public.options_sleeve_state FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_paper_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES public.options_candidate_observations (id) ON DELETE CASCADE,
  sleeve_id text NOT NULL,
  signal_time timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  thesis text,
  status text NOT NULL DEFAULT 'open',
  UNIQUE (user_id, candidate_id, sleeve_id)
);

ALTER TABLE public.options_paper_signals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_paper_signals_tenant ON public.options_paper_signals;
CREATE POLICY options_paper_signals_tenant
  ON public.options_paper_signals FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_weekly_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  week_ending date NOT NULL,
  score numeric NOT NULL,
  prior_score numeric,
  wow_delta numeric,
  direction text NOT NULL CHECK (direction IN ('up', 'down', 'unchanged')),
  components jsonb NOT NULL DEFAULT '{}'::jsonb,
  drivers text[] NOT NULL DEFAULT '{}',
  narrative text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, week_ending)
);

ALTER TABLE public.options_weekly_scores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_weekly_scores_tenant ON public.options_weekly_scores;
CREATE POLICY options_weekly_scores_tenant
  ON public.options_weekly_scores FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('month_1', 'month_2', 'day_90', 'adhoc')),
  as_of date NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('no_go', 'stay_shadow', 'discuss_tiny_live')),
  evidence_confidence numeric NOT NULL DEFAULT 0,
  score numeric,
  blockers text[] NOT NULL DEFAULT '{}',
  recommendations text[] NOT NULL DEFAULT '{}',
  body jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (user_id, kind, as_of)
);

ALTER TABLE public.options_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_assessments_tenant ON public.options_assessments;
CREATE POLICY options_assessments_tenant
  ON public.options_assessments FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_run_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  job_name text NOT NULL,
  target_date date,
  started_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  ended_at timestamptz,
  symbols_current text[] NOT NULL DEFAULT '{}',
  symbols_stale text[] NOT NULL DEFAULT '{}',
  symbols_missing text[] NOT NULL DEFAULT '{}',
  observations_recorded integer NOT NULL DEFAULT 0,
  sleeve_opens integer NOT NULL DEFAULT 0,
  exit_code integer,
  errors text,
  notes text
);

CREATE INDEX IF NOT EXISTS options_run_log_user_idx
  ON public.options_run_log (user_id, started_at DESC);

ALTER TABLE public.options_run_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_run_log_tenant ON public.options_run_log;
CREATE POLICY options_run_log_tenant
  ON public.options_run_log FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.options_postmortems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  candidate_id uuid REFERENCES public.options_candidate_observations (id) ON DELETE SET NULL,
  outcome text,
  process_grade text,
  lesson text NOT NULL,
  regime text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.options_postmortems ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS options_postmortems_tenant ON public.options_postmortems;
CREATE POLICY options_postmortems_tenant
  ON public.options_postmortems FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
