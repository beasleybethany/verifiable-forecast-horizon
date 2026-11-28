-- OPERATOR-ONLY: NOT an automatic migration. Run with psql -v ON_ERROR_STOP=1.
-- Requires explicit approval, verified backup, quiesced app/scheduler writes,
-- no concurrent schema changes, and fresh catalog comparison. Never run blindly.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
LOCK TABLE drizzle.__drizzle_migrations, public.worker_leases, public.telegram_alerts IN ACCESS EXCLUSIVE MODE;
DO $verify$
DECLARE actual_body text; definer boolean; cfg text[]; rettype oid; role_name text; priv text;
BEGIN
  -- Exactly the observed prefix; any unexpected ledger entry aborts.
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> 3 OR EXISTS (
    SELECT * FROM (VALUES ('61578e75d9c2798528aab453ea6903894da392a3fd96a82b03c905499807d826', 1794924347415),
      ('cbcfc84ce73b2fdd113059420a81b3c36c32c02b5ce379a18bf6c7d488912d44', 1794925878687),
      ('6d2bc12f768193bac9940cb6548f313c7db91bab7cf7dfda29ca967683f0d46c', 1795579798684)) AS e(hash,created_at)
    EXCEPT SELECT hash,created_at FROM drizzle.__drizzle_migrations
  ) THEN RAISE EXCEPTION 'Migration ledger changed; stop and re-audit'; END IF;
  IF EXISTS (SELECT 1 FROM public.worker_leases WHERE locked_until >= clock_timestamp()) THEN
    RAISE EXCEPTION 'Active worker lease; stop and quiesce writers';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='telegram_alerts') <> 13 OR EXISTS (
    SELECT * FROM (VALUES ('id','uuid','NO','gen_random_uuid()'),
      ('ticker','text','NO',NULL),
      ('asset','text','NO',NULL),
      ('signal','text','NO',NULL),
      ('net_edge','double precision','NO',NULL),
      ('status','text','NO','''pending''::text'),
      ('attempts','integer','NO','0'),
      ('next_attempt_at','timestamp with time zone','NO','now()'),
      ('last_error','text','YES',NULL),
      ('telegram_message_id','text','YES',NULL),
      ('created_at','timestamp with time zone','NO','now()'),
      ('updated_at','timestamp with time zone','NO','now()'),
      ('sent_at','timestamp with time zone','YES',NULL)) AS e(column_name,data_type,is_nullable,column_default)
    EXCEPT SELECT column_name::text,data_type::text,is_nullable::text,column_default::text FROM information_schema.columns WHERE table_schema='public' AND table_name='telegram_alerts'
  ) THEN RAISE EXCEPTION 'Telegram table shape mismatch'; END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid='public.telegram_alerts'::regclass) <> 6 OR EXISTS (
    SELECT * FROM (VALUES ('telegram_alerts_attempts_check','CHECK ((attempts >= 0))'),
      ('telegram_alerts_net_edge_check','CHECK ((net_edge >= (0.065)::double precision))'),
      ('telegram_alerts_pkey','PRIMARY KEY (id)'),
      ('telegram_alerts_signal_check','CHECK ((signal = ANY (ARRAY[''ENTER YES''::text, ''ENTER NO''::text])))'),
      ('telegram_alerts_status_check','CHECK ((status = ANY (ARRAY[''pending''::text, ''sending''::text, ''sent''::text, ''failed''::text])))'),
      ('telegram_alerts_ticker_signal_unique','UNIQUE (ticker, signal)')) AS e(name,definition)
    EXCEPT SELECT conname::text,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.telegram_alerts'::regclass AND convalidated
  ) THEN RAISE EXCEPTION 'Telegram constraints mismatch'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.telegram_alerts_retry_idx') AND indisvalid AND indrelid='public.telegram_alerts'::regclass AND pg_get_indexdef(indexrelid)='CREATE INDEX telegram_alerts_retry_idx ON public.telegram_alerts USING btree (status, next_attempt_at) WHERE (status = ANY (ARRAY[''pending''::text, ''failed''::text]))') THEN RAISE EXCEPTION 'Telegram retry index mismatch'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.telegram_alerts'::regclass) OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='telegram_alerts') THEN RAISE EXCEPTION 'Unexpected Telegram RLS/policies'; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege(role_name,'public.telegram_alerts',priv) THEN RAISE EXCEPTION 'Unexpected Telegram grant'; END IF;
    END LOOP;
  END LOOP;
  FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF NOT has_table_privilege('service_role','public.telegram_alerts',priv) THEN RAISE EXCEPTION 'Missing Telegram service grant'; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='worker_leases' AND column_name='owner_token' AND data_type='uuid' AND is_nullable='YES' AND column_default IS NULL) THEN RAISE EXCEPTION 'Lease owner column mismatch'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.worker_leases'::regclass) OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='worker_leases') THEN RAISE EXCEPTION 'Unexpected lease RLS/policies'; END IF;
  SELECT prosrc, prosecdef, proconfig, prorettype INTO actual_body, definer, cfg, rettype FROM pg_proc WHERE oid=to_regprocedure('public.acquire_worker_lease(text,integer)');
  IF NOT FOUND OR definer IS DISTINCT FROM true OR rettype IS DISTINCT FROM 'uuid'::regtype OR NOT (
    (btrim(actual_body, E' \n\r\t') = $expected$WITH lease_token AS (
    SELECT pg_catalog.gen_random_uuid() AS token
  ),
  acquired AS (
    INSERT INTO public.worker_leases (name, locked_until, owner_token)
    SELECT p_name, pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds), token
    FROM lease_token
    ON CONFLICT (name) DO UPDATE
      SET locked_until = EXCLUDED.locked_until,
          owner_token = EXCLUDED.owner_token
      WHERE public.worker_leases.locked_until < pg_catalog.now()
    RETURNING owner_token
  )
  SELECT owner_token FROM acquired;$expected$ AND cfg = ARRAY['search_path=""'])
    OR (btrim(actual_body, E' \n\r\t') = $legacy$WITH lease_token AS (
    SELECT gen_random_uuid() AS token
  ),
  acquired AS (
    INSERT INTO public.worker_leases (name, locked_until, owner_token)
    SELECT p_name, now() + make_interval(secs => p_ttl_seconds), token
    FROM lease_token
    ON CONFLICT (name) DO UPDATE
      SET locked_until = EXCLUDED.locked_until,
          owner_token = EXCLUDED.owner_token
      WHERE public.worker_leases.locked_until < now()
    RETURNING owner_token
  )
  SELECT owner_token FROM acquired;$legacy$ AND cfg = ARRAY['search_path=public'])
  ) IS TRUE THEN RAISE EXCEPTION 'Unexpected function definition: public.acquire_worker_lease(text,integer)'; END IF;
  IF has_function_privilege('anon','public.acquire_worker_lease(text,integer)','EXECUTE') OR has_function_privilege('authenticated','public.acquire_worker_lease(text,integer)','EXECUTE') OR NOT has_function_privilege('service_role','public.acquire_worker_lease(text,integer)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected function grants: public.acquire_worker_lease(text,integer)'; END IF;
  SELECT prosrc, prosecdef, proconfig, prorettype INTO actual_body, definer, cfg, rettype FROM pg_proc WHERE oid=to_regprocedure('public.release_worker_lease(text,uuid)');
  IF NOT FOUND OR definer IS DISTINCT FROM true OR rettype IS DISTINCT FROM 'boolean'::regtype OR NOT (
    (btrim(actual_body, E' \n\r\t') = $expected$WITH released AS (
    UPDATE public.worker_leases
       SET locked_until = pg_catalog.now(), owner_token = NULL
     WHERE name = p_name AND owner_token = p_owner_token
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM released);$expected$ AND cfg = ARRAY['search_path=""'])
    OR (btrim(actual_body, E' \n\r\t') = $legacy$WITH released AS (
    UPDATE public.worker_leases
       SET locked_until = now(), owner_token = NULL
     WHERE name = p_name AND owner_token = p_owner_token
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM released);$legacy$ AND cfg = ARRAY['search_path=public'])
  ) IS TRUE THEN RAISE EXCEPTION 'Unexpected function definition: public.release_worker_lease(text,uuid)'; END IF;
  IF has_function_privilege('anon','public.release_worker_lease(text,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.release_worker_lease(text,uuid)','EXECUTE') OR NOT has_function_privilege('service_role','public.release_worker_lease(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected function grants: public.release_worker_lease(text,uuid)'; END IF;
  SELECT prosrc, prosecdef, proconfig, prorettype INTO actual_body, definer, cfg, rettype FROM pg_proc WHERE oid=to_regprocedure('public.review_stats(timestamptz,timestamptz)');
  IF NOT FOUND OR definer IS DISTINCT FROM true OR rettype IS DISTINCT FROM 'jsonb'::regtype OR NOT (
    (btrim(actual_body, E' \n\r\t') = $expected$WITH r AS (
    SELECT *,
      (official_direction = 'UP')::int AS y,
      COALESCE(p_up_calibrated, p_up_baseline) AS pm
    FROM public.records
    WHERE window_end >= p_start
      AND window_end < p_end
      AND kind = 'prediction'
  ),
  -- Match TrackRecord.summarize: only canonical, non-missed, officially
  -- settled checkpoints with valid predicted and official directions count.
  s AS (
    SELECT *
    FROM r
    WHERE minute IN (3, 6, 9, 12)
      AND NOT missed
      AND official_result IN ('YES', 'NO')
      AND direction IN ('UP', 'DOWN')
      AND official_direction IN ('UP', 'DOWN')
  )
  SELECT jsonb_build_object(
    'issued', (SELECT count(*) FROM r WHERE NOT missed),
    'missed', (SELECT count(*) FROM r WHERE missed),
    'pending', (SELECT count(*) FROM r WHERE official_result = 'PENDING'),
    'settled', (SELECT count(*) FROM s),
    'windows_settled', (SELECT count(DISTINCT ticker) FROM s),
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
  );$expected$ AND cfg = ARRAY['search_path=public'])
  ) IS TRUE THEN RAISE EXCEPTION 'Unexpected function definition: public.review_stats(timestamptz,timestamptz)'; END IF;
  IF has_function_privilege('anon','public.review_stats(timestamptz,timestamptz)','EXECUTE') OR has_function_privilege('authenticated','public.review_stats(timestamptz,timestamptz)','EXECUTE') OR NOT has_function_privilege('service_role','public.review_stats(timestamptz,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected function grants: public.review_stats(timestamptz,timestamptz)'; END IF;
END;
$verify$;

-- Converge the two existing lease functions to the exact committed 0004
-- implementation without dropping a function or adding an existing column.
CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_name text, p_ttl_seconds integer)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH lease_token AS (
    SELECT pg_catalog.gen_random_uuid() AS token
  ),
  acquired AS (
    INSERT INTO public.worker_leases (name, locked_until, owner_token)
    SELECT p_name, pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds), token
    FROM lease_token
    ON CONFLICT (name) DO UPDATE
      SET locked_until = EXCLUDED.locked_until,
          owner_token = EXCLUDED.owner_token
      WHERE public.worker_leases.locked_until < pg_catalog.now()
    RETURNING owner_token
  )
  SELECT owner_token FROM acquired;
$$;

CREATE OR REPLACE FUNCTION public.release_worker_lease(p_name text, p_owner_token uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH released AS (
    UPDATE public.worker_leases
       SET locked_until = pg_catalog.now(), owner_token = NULL
     WHERE name = p_name AND owner_token = p_owner_token
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM released);
$$;

REVOKE ALL ON FUNCTION public.acquire_worker_lease(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_worker_lease(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(text, uuid) TO service_role;

-- Only after the checks and convergence succeed, register missing hashes.
INSERT INTO drizzle.__drizzle_migrations (hash,created_at) VALUES
  ('251ca6dd15640e1efc996fce3850970f11ff84851e699e0cf72462f8093256a5', 1795651200000),
  ('314494f4f051bf53c96b258cf025c93c355d7d1891fe07555bdee169651313a9', 1795713622195),
  ('e22c58aaf4f9690ad81511b3f4053aecefccaa4faffe77c8cac67d9555a15ed9', 1795816219000);
DO $$ BEGIN
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> 6 THEN RAISE EXCEPTION 'Unexpected reconciled ledger count'; END IF;
END $$;
COMMIT;
