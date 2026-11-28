-- Forward-only access-control repair. Requires approved migration reconciliation
-- and verified deployment of the server-mediated public read boundary (PR #83).
-- No table/row deletion, no new public policies, no change to service grants.
DROP POLICY IF EXISTS "Prediction log is publicly readable" ON public.records;
DROP POLICY IF EXISTS "Settlement evidence is publicly readable" ON public.oracle_audit;
DROP POLICY IF EXISTS "Incidents are publicly readable" ON public.incidents;
DROP POLICY IF EXISTS "Candles are publicly readable" ON public.candles;
DROP POLICY IF EXISTS "Settled windows are publicly readable" ON public.kalshi_windows;
DROP POLICY IF EXISTS "Models are publicly readable" ON public.models;
DROP POLICY IF EXISTS "Validation runs are publicly readable" ON public.validation_runs;
DROP POLICY IF EXISTS "Model events are publicly readable" ON public.model_events;
DROP POLICY IF EXISTS "Error registry is publicly readable" ON public.error_logs;
DROP POLICY IF EXISTS "Drift alerts are publicly readable" ON public.drift_alerts;
DROP POLICY IF EXISTS "Data quality is publicly readable" ON public.data_quality;
DROP POLICY IF EXISTS "Worker runs are publicly readable" ON public.worker_runs;
DROP POLICY IF EXISTS "Education posts are publicly readable" ON public.education_posts;
DROP POLICY IF EXISTS "Research reviews are publicly readable" ON public.research_reviews;

DO $$
DECLARE
  t text;
  c text;
  seq text;
BEGIN
  FOREACH t IN ARRAY ARRAY['records','oracle_audit','incidents','candles','kalshi_windows','models','validation_runs','model_events','error_logs','drift_alerts','data_quality','worker_runs','worker_leases','education_posts','research_reviews','telegram_alerts'] LOOP
    -- Unknown policies are not silently removed: fail and inspect drift.
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t) THEN
      RAISE EXCEPTION 'Unexpected policy remains on %; stop and audit', t;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    -- Table-level revocation does not revoke independent column-level grants.
    FOR c IN SELECT attname::text FROM pg_attribute
             WHERE attrelid=to_regclass(format('public.%I',t)) AND attnum>0 AND NOT attisdropped LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', c,t);
      seq := pg_get_serial_sequence(format('public.%I',t),c);
      IF seq IS NOT NULL THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM PUBLIC, anon, authenticated',seq);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- Fail closed on inherited grants or incomplete revocation.
DO $$
DECLARE t text; r text; p text;
BEGIN
  FOREACH t IN ARRAY ARRAY['records','oracle_audit','incidents','candles','kalshi_windows','models','validation_runs','model_events','error_logs','drift_alerts','data_quality','worker_runs','worker_leases','education_posts','research_reviews','telegram_alerts'] LOOP
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege(r,format('public.%I',t),p) THEN
          RAISE EXCEPTION 'Client role % still has % on %',r,p,t;
        END IF;
      END LOOP;
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(r,format('public.%I',t),p) THEN
          RAISE EXCEPTION 'Client role % retains column % on %',r,p,t;
        END IF;
      END LOOP;
    END LOOP;
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
      IF NOT has_table_privilege('service_role',format('public.%I',t),p) THEN
        RAISE EXCEPTION 'Required service role grant missing on %: %',t,p;
      END IF;
    END LOOP;
  END LOOP;
END $$;
