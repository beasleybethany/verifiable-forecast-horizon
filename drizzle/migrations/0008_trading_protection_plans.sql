CREATE TABLE IF NOT EXISTS public.trading_protection_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('demo','live')),
  ticker text NOT NULL,
  side text NOT NULL CHECK (side IN ('YES','NO')),
  entry_order_id text NOT NULL,
  entry_client_order_id text NOT NULL,
  entry_count integer NOT NULL CHECK (entry_count > 0),
  remaining_count integer NOT NULL CHECK (remaining_count >= 0),
  entry_price_cents smallint NOT NULL CHECK (entry_price_cents BETWEEN 1 AND 99),
  stop_loss_cents smallint CHECK (stop_loss_cents BETWEEN 1 AND 99),
  take_profit_cents smallint CHECK (take_profit_cents BETWEEN 1 AND 99),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','triggering','exited','expired','cancelled')),
  last_price_cents smallint CHECK (last_price_cents BETWEEN 0 AND 99),
  trigger_reason text,
  triggered_at timestamptz,
  last_attempt_at timestamptz,
  exit_order_id text,
  exit_client_order_id text,
  exit_fill_count integer,
  exit_price_cents smallint CHECK (exit_price_cents BETWEEN 0 AND 99),
  last_error text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CONSTRAINT trading_protection_levels_check CHECK (
    stop_loss_cents IS NOT NULL OR take_profit_cents IS NOT NULL
  ),
  CONSTRAINT trading_protection_stop_check CHECK (
    stop_loss_cents IS NULL OR stop_loss_cents < entry_price_cents
  ),
  CONSTRAINT trading_protection_take_check CHECK (
    take_profit_cents IS NULL OR take_profit_cents > entry_price_cents
  )
);
CREATE INDEX IF NOT EXISTS trading_protection_status_idx
  ON public.trading_protection_plans (status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS trading_protection_active_unique
  ON public.trading_protection_plans (mode, ticker, side)
  WHERE status IN ('open','triggering');
ALTER TABLE public.trading_protection_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trading_protection_plans FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.trading_protection_plans TO service_role;