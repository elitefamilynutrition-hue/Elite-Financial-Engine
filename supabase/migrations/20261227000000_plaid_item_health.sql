-- Persist Plaid item health so the dashboard can show reconnect banners on load.
ALTER TABLE public.plaid_items
  ADD COLUMN IF NOT EXISTS item_status text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error_code text,
  ADD COLUMN IF NOT EXISTS last_error_message text;

COMMENT ON COLUMN public.plaid_items.item_status IS
  'unknown | healthy | login_required | error. Dashboard reconnect prompts read this without waiting for a manual sync.';
