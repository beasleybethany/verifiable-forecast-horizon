CREATE TABLE IF NOT EXISTS public.telegram_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticker text NOT NULL,
  asset text NOT NULL,
  signal text NOT NULL CHECK (signal IN ('ENTER YES', 'ENTER NO')),
  net_edge double precision NOT NULL CHECK (net_edge >= 0.065),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  telegram_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CONSTRAINT telegram_alerts_ticker_signal_unique UNIQUE (ticker, signal)
);

CREATE INDEX IF NOT EXISTS telegram_alerts_retry_idx
  ON public.telegram_alerts (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');

ALTER TABLE public.telegram_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.telegram_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_alerts TO service_role;
