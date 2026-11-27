-- Isolated PostgreSQL regression only. No production connection.
BEGIN;
DO $$
DECLARE t text; r text; p text;
BEGIN
  FOREACH t IN ARRAY ARRAY['records','oracle_audit','incidents','candles','kalshi_windows','models','validation_runs','model_events','error_logs','drift_alerts','data_quality','worker_runs','worker_leases','education_posts','research_reviews','telegram_alerts'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(format('public.%I',t))) THEN
      RAISE EXCEPTION 'RLS disabled: %',t;
    END IF;
    IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t) THEN
      RAISE EXCEPTION 'Unexpected public policy: %',t;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege(r,format('public.%I',t),p) THEN RAISE EXCEPTION 'client grant: % % %',r,t,p; END IF;
      END LOOP;
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(r,format('public.%I',t),p) THEN RAISE EXCEPTION 'column grant: % % %',r,t,p; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM count(*) FROM public.records;
    RAISE EXCEPTION 'anonymous raw read unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM count(*) FROM public.models;
    RAISE EXCEPTION 'authenticated raw model read unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT count(*) FROM public.records;
SELECT count(*) FROM public.models;
SELECT count(*) FROM public.oracle_audit;
SELECT count(*) FROM public.worker_runs;
SELECT public.review_stats('2026-11-26T00:00:00Z','2026-11-27T00:00:00Z');
RESET ROLE;
ROLLBACK;
