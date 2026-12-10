-- Operator Lab paper playground (admin-only app layer). Not part of sellable ECE.
CREATE TABLE IF NOT EXISTS public.lab_paper_portfolios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Playground $100',
  starting_cash numeric(12, 2) NOT NULL DEFAULT 100.00,
  cash numeric(12, 2) NOT NULL DEFAULT 100.00,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  stop_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS lab_paper_portfolios_one_active_per_user
  ON public.lab_paper_portfolios (user_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.lab_paper_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES public.lab_paper_portfolios (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  asset_class text NOT NULL DEFAULT 'etf' CHECK (asset_class IN ('etf', 'stock')),
  quantity numeric(18, 6) NOT NULL DEFAULT 0,
  avg_cost numeric(12, 4) NOT NULL DEFAULT 0,
  opened_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (portfolio_id, symbol)
);

CREATE TABLE IF NOT EXISTS public.lab_paper_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES public.lab_paper_portfolios (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  thesis text NOT NULL DEFAULT '',
  risk_notes text NOT NULL DEFAULT '',
  legs jsonb NOT NULL DEFAULT '[]'::jsonb,
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.lab_paper_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES public.lab_paper_portfolios (id) ON DELETE CASCADE,
  proposal_id uuid REFERENCES public.lab_paper_proposals (id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  quantity numeric(18, 6) NOT NULL,
  fill_price numeric(12, 4) NOT NULL,
  filled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lab_paper_digests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES public.lab_paper_portfolios (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'weekly' CHECK (kind IN ('daily', 'weekly', 'manual')),
  body text NOT NULL,
  equity numeric(12, 2),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Optional operator-fed Form 4 / news hints (not live broker data).
CREATE TABLE IF NOT EXISTS public.lab_signal_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('form4', 'news', 'manual')),
  symbol text,
  headline text NOT NULL,
  url text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lab_signal_inputs_user_created_idx
  ON public.lab_signal_inputs (user_id, created_at DESC);

ALTER TABLE public.lab_paper_portfolios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_paper_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_paper_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_paper_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_paper_digests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_signal_inputs ENABLE ROW LEVEL SECURITY;

-- Lab APIs use service role; keep owner read policies for debugging in SQL editor.
DROP POLICY IF EXISTS lab_paper_portfolios_owner ON public.lab_paper_portfolios;
CREATE POLICY lab_paper_portfolios_owner ON public.lab_paper_portfolios
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS lab_paper_positions_owner ON public.lab_paper_positions;
CREATE POLICY lab_paper_positions_owner ON public.lab_paper_positions
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS lab_paper_proposals_owner ON public.lab_paper_proposals;
CREATE POLICY lab_paper_proposals_owner ON public.lab_paper_proposals
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS lab_paper_orders_owner ON public.lab_paper_orders;
CREATE POLICY lab_paper_orders_owner ON public.lab_paper_orders
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS lab_paper_digests_owner ON public.lab_paper_digests;
CREATE POLICY lab_paper_digests_owner ON public.lab_paper_digests
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS lab_signal_inputs_owner ON public.lab_signal_inputs;
CREATE POLICY lab_signal_inputs_owner ON public.lab_signal_inputs
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

COMMENT ON TABLE public.lab_paper_portfolios IS 'Lab-only paper money. No live broker execution.';
