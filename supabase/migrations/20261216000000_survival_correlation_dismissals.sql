-- Persist "not related" answers for Survival Floor credit/charge match prompts.
-- credit_tx_id NULL = dismiss all candidates for that outflow (stop asking).

CREATE TABLE IF NOT EXISTS public.survival_correlation_dismissals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  outflow_tx_id uuid NOT NULL REFERENCES public.transactions (id) ON DELETE CASCADE,
  credit_tx_id uuid REFERENCES public.transactions (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- One "dismiss entire outflow" row per user/outflow.
CREATE UNIQUE INDEX IF NOT EXISTS survival_correlation_dismissals_outflow_all
  ON public.survival_correlation_dismissals (user_id, outflow_tx_id)
  WHERE credit_tx_id IS NULL;

-- One dismissal per specific pair.
CREATE UNIQUE INDEX IF NOT EXISTS survival_correlation_dismissals_pair
  ON public.survival_correlation_dismissals (user_id, outflow_tx_id, credit_tx_id)
  WHERE credit_tx_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS survival_correlation_dismissals_user_idx
  ON public.survival_correlation_dismissals (user_id);

ALTER TABLE public.survival_correlation_dismissals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS survival_correlation_dismissals_tenant ON public.survival_correlation_dismissals;
CREATE POLICY survival_correlation_dismissals_tenant
  ON public.survival_correlation_dismissals
  FOR ALL
  TO public
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.survival_correlation_dismissals IS
  'User said charge/credit pair (or entire outflow) is unrelated — do not re-prompt.';
