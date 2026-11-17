ALTER TABLE public.records DROP CONSTRAINT records_minute_check;
ALTER TABLE public.records ADD CONSTRAINT records_minute_check CHECK (minute IN (3,5,6,7,9,11,12,13));
ALTER TABLE public.records
  ADD COLUMN p_up_calibrated double precision,
  ADD COLUMN p_up_baseline double precision,
  ADD COLUMN model_id uuid,
  ADD COLUMN model_validated boolean NOT NULL DEFAULT false,
  ADD COLUMN features jsonb,
  ADD COLUMN regime_vol text,
  ADD COLUMN regime_liq text,
  ADD COLUMN gate text,
  ADD COLUMN would_side text,
  ADD COLUMN would_edge double precision,
  ADD COLUMN outcome_class text;
CREATE INDEX records_asset_settled_idx ON public.records (asset, settled_at DESC);
COMMENT ON TABLE public.incidents IS 'DEPRECATED: replaced by error_logs';

CREATE TABLE public.candles (
  asset text NOT NULL,
  source text NOT NULL DEFAULT 'coinbase',
  t timestamptz NOT NULL,
  o double precision NOT NULL,
  h double precision NOT NULL,
  l double precision NOT NULL,
  c double precision NOT NULL,
  v double precision NOT NULL,
  PRIMARY KEY (asset, source, t)
);
GRANT SELECT ON public.candles TO anon, authenticated;
GRANT ALL ON public.candles TO service_role;
ALTER TABLE public.candles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Candles are publicly readable" ON public.candles FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.kalshi_windows (
  ticker text PRIMARY KEY,
  asset text NOT NULL,
  series text NOT NULL,
  open_time timestamptz NOT NULL,
  close_time timestamptz NOT NULL,
  strike double precision,
  result text,
  expiration_value double precision,
  yes_direction text,
  rules_sha256 text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalshi_windows_asset_close_idx ON public.kalshi_windows (asset, close_time DESC);
GRANT SELECT ON public.kalshi_windows TO anon, authenticated;
GRANT ALL ON public.kalshi_windows TO service_role;
ALTER TABLE public.kalshi_windows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Settled windows are publicly readable" ON public.kalshi_windows FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset text NOT NULL,
  version text NOT NULL UNIQUE,
  feature_version text NOT NULL,
  status text NOT NULL,
  validated boolean NOT NULL DEFAULT false,
  trained_at timestamptz NOT NULL DEFAULT now(),
  train_start timestamptz,
  train_end timestamptz,
  n_samples integer NOT NULL DEFAULT 0,
  params jsonb NOT NULL,
  metrics jsonb NOT NULL,
  promoted_at timestamptz,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  CONSTRAINT models_status_check CHECK (status IN ('current_production','previous_production','experimental','rejected','retired'))
);
CREATE UNIQUE INDEX models_one_production ON public.models (asset) WHERE status = 'current_production';
CREATE UNIQUE INDEX models_one_previous ON public.models (asset) WHERE status = 'previous_production';
CREATE INDEX models_asset_trained_idx ON public.models (asset, trained_at DESC);
GRANT SELECT ON public.models TO anon, authenticated;
GRANT ALL ON public.models TO service_role;
ALTER TABLE public.models ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Models are publicly readable" ON public.models FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.validation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id uuid NOT NULL,
  asset text NOT NULL,
  ran_at timestamptz NOT NULL DEFAULT now(),
  n_samples integer NOT NULL,
  n_excluded integer NOT NULL DEFAULT 0,
  folds jsonb NOT NULL,
  model_brier double precision,
  baseline_brier double precision,
  model_logloss double precision,
  baseline_logloss double precision,
  brier_improvement double precision,
  calibration jsonb,
  false_signal_model double precision,
  false_signal_baseline double precision,
  passed boolean NOT NULL,
  gate_reasons text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX validation_runs_asset_idx ON public.validation_runs (asset, ran_at DESC);
GRANT SELECT ON public.validation_runs TO anon, authenticated;
GRANT ALL ON public.validation_runs TO service_role;
ALTER TABLE public.validation_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Validation runs are publicly readable" ON public.validation_runs FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.model_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  asset text NOT NULL,
  model_id uuid,
  event text NOT NULL,
  reason text NOT NULL,
  evidence jsonb
);
CREATE INDEX model_events_at_idx ON public.model_events (at DESC);
GRANT SELECT ON public.model_events TO anon, authenticated;
GRANT ALL ON public.model_events TO service_role;
ALTER TABLE public.model_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Model events are publicly readable" ON public.model_events FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.error_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL UNIQUE,
  category text NOT NULL,
  severity text NOT NULL,
  asset text,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  blocks_signals boolean NOT NULL DEFAULT false,
  repair_action text,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  occurrences integer NOT NULL DEFAULT 1,
  evidence jsonb,
  resolved_at timestamptz,
  verification jsonb,
  CONSTRAINT error_logs_severity_check CHECK (severity IN ('low','medium','high')),
  CONSTRAINT error_logs_status_check CHECK (status IN ('open','auto_repaired','resolved'))
);
CREATE INDEX error_logs_status_idx ON public.error_logs (status, last_seen DESC);
GRANT SELECT ON public.error_logs TO anon, authenticated;
GRANT ALL ON public.error_logs TO service_role;
ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Error registry is publicly readable" ON public.error_logs FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.drift_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset text NOT NULL,
  model_id uuid,
  kind text NOT NULL,
  severity text NOT NULL DEFAULT 'high',
  active boolean NOT NULL DEFAULT true,
  message text NOT NULL,
  metric jsonb,
  raised_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  clear_evidence jsonb
);
CREATE UNIQUE INDEX drift_alerts_one_active ON public.drift_alerts (asset, kind) WHERE active;
GRANT SELECT ON public.drift_alerts TO anon, authenticated;
GRANT ALL ON public.drift_alerts TO service_role;
ALTER TABLE public.drift_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Drift alerts are publicly readable" ON public.drift_alerts FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.data_quality (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  asset text NOT NULL,
  providers jsonb NOT NULL,
  disagreement_pct double precision,
  missing_candles_60 integer,
  score double precision
);
CREATE INDEX data_quality_asset_at_idx ON public.data_quality (asset, at DESC);
GRANT SELECT ON public.data_quality TO anon, authenticated;
GRANT ALL ON public.data_quality TO service_role;
ALTER TABLE public.data_quality ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Data quality is publicly readable" ON public.data_quality FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.worker_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task text NOT NULL,
  trigger text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok boolean,
  steps jsonb,
  error text
);
CREATE INDEX worker_runs_task_idx ON public.worker_runs (task, started_at DESC);
GRANT SELECT ON public.worker_runs TO anon, authenticated;
GRANT ALL ON public.worker_runs TO service_role;
ALTER TABLE public.worker_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Worker runs are publicly readable" ON public.worker_runs FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.worker_leases (
  name text PRIMARY KEY,
  locked_until timestamptz NOT NULL
);
GRANT ALL ON public.worker_leases TO service_role;
ALTER TABLE public.worker_leases ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.education_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  asset text NOT NULL,
  ticker text NOT NULL UNIQUE,
  window_end timestamptz NOT NULL,
  kind text NOT NULL,
  outcome_class text,
  title text NOT NULL,
  plain text NOT NULL,
  technical text NOT NULL,
  sample_note text NOT NULL,
  details jsonb,
  model_version text
);
CREATE INDEX education_posts_window_idx ON public.education_posts (window_end DESC);
GRANT SELECT ON public.education_posts TO anon, authenticated;
GRANT ALL ON public.education_posts TO service_role;
ALTER TABLE public.education_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Education posts are publicly readable" ON public.education_posts FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.research_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  status text NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  summary text NOT NULL,
  content jsonb NOT NULL,
  CONSTRAINT research_reviews_period_check CHECK (period IN ('daily','weekly')),
  CONSTRAINT research_reviews_status_check CHECK (status IN ('partial','final')),
  CONSTRAINT research_reviews_unique UNIQUE (period, period_start)
);
GRANT SELECT ON public.research_reviews TO anon, authenticated;
GRANT ALL ON public.research_reviews TO service_role;
ALTER TABLE public.research_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Research reviews are publicly readable" ON public.research_reviews FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_name text, p_ttl_seconds integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    INSERT INTO public.worker_leases (name, locked_until) VALUES (p_name, now() + make_interval(secs => p_ttl_seconds))
    ON CONFLICT (name) DO UPDATE SET locked_until = excluded.locked_until WHERE public.worker_leases.locked_until < now()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM u);
$$;

CREATE OR REPLACE FUNCTION public.ingest_bounds()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'candles', COALESCE((SELECT jsonb_object_agg(asset, jsonb_build_object('min', mn, 'max', mx, 'n', n)) FROM (SELECT asset, min(t) mn, max(t) mx, count(*) n FROM public.candles WHERE source = 'coinbase' GROUP BY asset) a), '{}'::jsonb),
    'windows', COALESCE((SELECT jsonb_object_agg(asset, jsonb_build_object('min', mn, 'max', mx, 'n', n)) FROM (SELECT asset, min(close_time) mn, max(close_time) mx, count(*) n FROM public.kalshi_windows GROUP BY asset) w), '{}'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.apply_settlements(p jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  UPDATE public.records r SET
    official_result = s.official_result,
    official_direction = s.official_direction,
    settled_at = s.settled_at,
    net_pnl = s.net_pnl,
    outcome_class = s.outcome_class
  FROM jsonb_to_recordset(p) AS s(id uuid, official_result text, official_direction text, settled_at timestamptz, net_pnl double precision, outcome_class text)
  WHERE r.id = s.id AND r.official_result = 'PENDING';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.log_checks(p jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c jsonb; n integer := 0;
BEGIN
  FOR c IN SELECT * FROM jsonb_array_elements(p) LOOP
    IF (c->>'ok')::boolean THEN
      UPDATE public.error_logs SET
        status = CASE WHEN repair_action IS NOT NULL AND severity <> 'high' THEN 'auto_repaired' ELSE 'resolved' END,
        resolved_at = now(),
        verification = jsonb_build_object('checked_at', now(), 'observation', c->'evidence')
      WHERE fingerprint = c->>'fingerprint' AND status = 'open';
    ELSE
      INSERT INTO public.error_logs (fingerprint, category, severity, asset, message, blocks_signals, repair_action, evidence)
      VALUES (c->>'fingerprint', c->>'category', c->>'severity', c->>'asset', left(c->>'message', 500), COALESCE((c->>'blocks')::boolean, false), c->>'repair', c->'evidence')
      ON CONFLICT (fingerprint) DO UPDATE SET
        last_seen = now(),
        occurrences = public.error_logs.occurrences + 1,
        message = excluded.message,
        evidence = excluded.evidence,
        severity = excluded.severity,
        blocks_signals = excluded.blocks_signals,
        status = 'open',
        resolved_at = NULL,
        verification = NULL,
        first_seen = CASE WHEN public.error_logs.status = 'open' THEN public.error_logs.first_seen ELSE now() END;
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.review_stats(p_start timestamptz, p_end timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH r AS (
    SELECT *, (official_direction = 'UP')::int AS y, COALESCE(p_up_calibrated, p_up_baseline) AS pm
    FROM public.records WHERE window_end >= p_start AND window_end < p_end AND kind = 'prediction'
  ), s AS (SELECT * FROM r WHERE NOT missed AND official_direction IS NOT NULL)
  SELECT jsonb_build_object(
    'issued', (SELECT count(*) FROM r WHERE NOT missed),
    'missed', (SELECT count(*) FROM r WHERE missed),
    'pending', (SELECT count(*) FROM r WHERE official_result = 'PENDING'),
    'settled', (SELECT count(*) FROM s),
    'windows_settled', (SELECT count(DISTINCT ticker) FROM r WHERE official_result <> 'PENDING'),
    'signals', (SELECT count(*) FROM r WHERE signal LIKE 'ENTER%' OR signal LIKE 'BUY%'),
    'signals_won', (SELECT count(*) FROM r WHERE (signal LIKE 'ENTER%' OR signal LIKE 'BUY%') AND net_pnl > 0),
    'paper_pnl', (SELECT COALESCE(sum(net_pnl), 0) FROM r),
    'blocked', (SELECT count(*) FROM r WHERE outcome_class IN ('Missed Opportunity','Valid NO SIGNAL')),
    'by_asset', (SELECT COALESCE(jsonb_agg(x ORDER BY x.asset), '[]'::jsonb) FROM (
      SELECT asset, count(*) n, count(*) FILTER (WHERE direction = official_direction) right_n,
        avg(power(p_up_calibrated - y, 2)) FILTER (WHERE p_up_calibrated IS NOT NULL) brier_model,
        avg(power(p_up_baseline - y, 2)) FILTER (WHERE p_up_baseline IS NOT NULL) brier_baseline,
        COALESCE(sum(net_pnl), 0) pnl, count(*) FILTER (WHERE net_pnl IS NOT NULL) trades
      FROM s GROUP BY asset) x),
    'by_class', (SELECT COALESCE(jsonb_object_agg(k, n), '{}'::jsonb) FROM (SELECT COALESCE(outcome_class, 'Unclassified') k, count(*) n FROM r WHERE official_result <> 'PENDING' GROUP BY 1) x),
    'by_model', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
      SELECT model_version, count(*) n, count(*) FILTER (WHERE direction = official_direction) right_n,
        avg(power(pm - y, 2)) brier, COALESCE(sum(net_pnl), 0) pnl
      FROM s GROUP BY model_version) x),
    'by_regime', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
      SELECT COALESCE(regime_vol, 'unknown') regime_vol, COALESCE(regime_liq, 'unknown') regime_liq, count(*) n,
        count(*) FILTER (WHERE direction = official_direction) right_n, avg(power(pm - y, 2)) brier
      FROM s GROUP BY 1, 2) x),
    'worker_runs', (SELECT COALESCE(jsonb_object_agg(task, n), '{}'::jsonb) FROM (SELECT task, count(*) n FROM public.worker_runs WHERE started_at >= p_start AND started_at < p_end AND ok GROUP BY task) w),
    'errors_opened', (SELECT count(*) FROM public.error_logs WHERE first_seen >= p_start AND first_seen < p_end),
    'high_errors', (SELECT COALESCE(jsonb_agg(jsonb_build_object('category', category, 'asset', asset, 'message', message, 'status', status)), '[]'::jsonb) FROM public.error_logs WHERE severity = 'high' AND last_seen >= p_start AND first_seen < p_end),
    'drift_alerts', (SELECT COALESCE(jsonb_agg(jsonb_build_object('asset', asset, 'kind', kind, 'message', message, 'active', active)), '[]'::jsonb) FROM public.drift_alerts WHERE raised_at < p_end AND (cleared_at IS NULL OR cleared_at >= p_start)),
    'model_events', (SELECT COALESCE(jsonb_agg(jsonb_build_object('at', at, 'asset', asset, 'event', event, 'reason', reason) ORDER BY at), '[]'::jsonb) FROM public.model_events WHERE at >= p_start AND at < p_end)
  );
$$;

REVOKE ALL ON FUNCTION public.acquire_worker_lease(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ingest_bounds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_settlements(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_checks(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_stats(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ingest_bounds() TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_settlements(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_checks(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_stats(timestamptz, timestamptz) TO service_role;