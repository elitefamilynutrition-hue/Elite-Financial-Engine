-- Per-sleeve written policies for Investment Engine mix vs advised mix.

CREATE TABLE IF NOT EXISTS public.lab_sleeve_policies (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('401k', 'long_term')),
  equity_pct numeric NOT NULL DEFAULT 60,
  bonds_pct numeric NOT NULL DEFAULT 30,
  cash_pct numeric NOT NULL DEFAULT 5,
  other_pct numeric NOT NULL DEFAULT 5,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, role)
);

ALTER TABLE public.lab_sleeve_policies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_sleeve_policies_tenant ON public.lab_sleeve_policies;
CREATE POLICY lab_sleeve_policies_tenant
  ON public.lab_sleeve_policies FOR ALL TO public
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.lab_sleeve_policies IS
  'Investment Engine target mix per 401(k) and Fidelity long-term sleeve. Advisory only.';
