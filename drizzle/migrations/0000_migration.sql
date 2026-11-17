CREATE TABLE public.records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticker text NOT NULL,
  asset text NOT NULL,
  kind text NOT NULL DEFAULT 'prediction',
  minute smallint NOT NULL,
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  scheduled_at timestamptz NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  missed boolean NOT NULL DEFAULT false,
  probability double precision,
  edge double precision,
  signal text NOT NULL DEFAULT 'NO BET',
  reason text,
  quality text,
  model_version text NOT NULL,
  direction text,
  side text,
  quantity integer NOT NULL DEFAULT 1,
  entry_price double precision,
  fees double precision,
  yes_ask double precision,
  no_ask double precision,
  spot double precision,
  reference double precision,
  rules_sha256 text,
  official_result text NOT NULL DEFAULT 'PENDING',
  official_direction text,
  settled_at timestamptz,
  net_pnl double precision,
  inputs jsonb,
  CONSTRAINT records_kind_check CHECK (kind IN ('prediction','paper')),
  CONSTRAINT records_minute_check CHECK (minute IN (3,6,9,12)),
  CONSTRAINT records_result_check CHECK (official_result IN ('PENDING','YES','NO')),
  CONSTRAINT records_direction_check CHECK (direction IS NULL OR direction IN ('UP','DOWN')),
  CONSTRAINT records_side_check CHECK (side IS NULL OR side IN ('YES','NO')),
  CONSTRAINT records_unique_mark UNIQUE (ticker, minute, kind)
);
CREATE INDEX records_window_end_idx ON public.records (window_end DESC);
CREATE INDEX records_pending_idx ON public.records (official_result) WHERE official_result = 'PENDING';

GRANT SELECT ON public.records TO anon, authenticated;
GRANT ALL ON public.records TO service_role;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Prediction log is publicly readable" ON public.records FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.oracle_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticker text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  source_url text NOT NULL,
  result text,
  rules_sha256 text,
  response jsonb NOT NULL
);
CREATE INDEX oracle_audit_ticker_idx ON public.oracle_audit (ticker, received_at DESC);
GRANT SELECT ON public.oracle_audit TO anon, authenticated;
GRANT ALL ON public.oracle_audit TO service_role;
ALTER TABLE public.oracle_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Settlement evidence is publicly readable" ON public.oracle_audit FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.incidents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  message text NOT NULL
);
CREATE INDEX incidents_time_idx ON public.incidents (occurred_at DESC);
GRANT SELECT ON public.incidents TO anon, authenticated;
GRANT ALL ON public.incidents TO service_role;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Incidents are publicly readable" ON public.incidents FOR SELECT TO anon, authenticated USING (true);