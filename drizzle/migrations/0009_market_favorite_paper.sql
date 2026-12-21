-- Independent paper benchmark; deliberately not part of model records or training.
CREATE TABLE public.market_favorite_paper (
  series text NOT NULL,
  asset text NOT NULL,
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  captured_at timestamptz NOT NULL,
  policy text NOT NULL,
  ticker text,
  quote_at timestamptz,
  rules_hash text,
  skip_reason text,
  side text,
  ask_units integer,
  fee_units integer,
  yes_ask_units integer,
  no_ask_units integer,
  yes_bid_units integer,
  no_bid_units integer,
  official_result text,
  settled_at timestamptz,
  last_checked_at timestamptz,
  pnl_units integer GENERATED ALWAYS AS (
    CASE WHEN official_result IS NOT NULL THEN (CASE WHEN side = official_result THEN 10000 ELSE 0 END) - ask_units - fee_units END
  ) STORED,
  PRIMARY KEY (series, window_start),
  CHECK (window_end = window_start + interval '15 minutes'),
  CHECK (captured_at >= window_start + interval '11 minutes' AND captured_at < window_end),
  CHECK (side IS NULL OR side IN ('YES','NO')),
  CHECK (official_result IS NULL OR official_result IN ('YES','NO')),
  CHECK ((official_result IS NULL) = (settled_at IS NULL)),
  CHECK (settled_at IS NULL OR (side IS NOT NULL AND settled_at >= window_end)),
  CHECK (
    (skip_reason IS NOT NULL AND side IS NULL AND ask_units IS NULL AND fee_units IS NULL)
    OR (skip_reason IS NULL AND side IS NOT NULL AND ticker IS NOT NULL AND rules_hash IS NOT NULL
        AND quote_at IS NOT NULL AND quote_at BETWEEN captured_at - interval '4 seconds' AND captured_at
        AND ask_units IS NOT NULL AND fee_units IS NOT NULL AND ask_units BETWEEN 1 AND 9999
        AND fee_units >= 0 AND ask_units + fee_units <= 10000)
  )
);
CREATE INDEX market_favorite_pending_idx ON public.market_favorite_paper (last_checked_at ASC NULLS FIRST, window_end)
  WHERE side IS NOT NULL AND official_result IS NULL;
ALTER TABLE public.market_favorite_paper ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.market_favorite_paper FROM public, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.market_favorite_paper TO service_role;
GRANT UPDATE (official_result, settled_at, last_checked_at) ON public.market_favorite_paper TO service_role;
