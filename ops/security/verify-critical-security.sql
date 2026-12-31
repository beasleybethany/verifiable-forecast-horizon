-- Run against disposable CI database only.
BEGIN;
DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['records','error_logs','validation_runs','research_reviews','assistant_quota'] LOOP
    IF has_any_column_privilege('anon','public.' || target,'SELECT')
       OR has_any_column_privilege('authenticated','public.' || target,'SELECT')
       OR NOT has_table_privilege('service_role','public.' || target,'SELECT') THEN
      RAISE EXCEPTION 'Unexpected privilege for %',target;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','public.reserve_assistant_quota(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.reserve_assistant_quota(uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.reserve_assistant_quota(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected quota function privilege';
  END IF;
END $$;
-- Protect future additive public tables and views; verification only, never schema mutation.
DO $$
DECLARE obj record; role_name text;
BEGIN
  FOR obj IN SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions
       FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')
  LOOP
    IF obj.relkind IN ('r','p') AND NOT obj.relrowsecurity THEN
      RAISE EXCEPTION 'Public table lacks RLS: %',obj.relname;
    END IF;
    IF obj.relkind='v' AND NOT COALESCE('security_invoker=true'=ANY(obj.reloptions),false) THEN
      RAISE EXCEPTION 'Public view must preserve underlying RLS with security_invoker=true: %',obj.relname;
    END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_table_privilege(role_name,obj.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
          OR has_any_column_privilege(role_name,obj.oid,'INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Unexpected public write privilege on % for %',obj.relname,role_name;
      END IF;
      IF obj.relkind='m' AND has_table_privilege(role_name,obj.oid,'SELECT') THEN
        RAISE EXCEPTION 'Public materialized view must not bypass underlying RLS: %',obj.relname;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'Public RLS, table/column write grants and invoker view invariants passed';
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid := '00000000-0000-4000-8000-000000000001';
DECLARE b uuid := '00000000-0000-4000-8000-000000000002';
DECLARE i integer;
BEGIN
  -- Seed the current minute rather than depending on how close the test is to a boundary.
  FOR i IN 1..10 LOOP
    IF NOT public.reserve_assistant_quota(a) THEN RAISE EXCEPTION 'Quota rejected allowed request'; END IF;
  END LOOP;
  IF NOT public.reserve_assistant_quota(b) THEN RAISE EXCEPTION 'Other subject unexpectedly blocked'; END IF;
  -- Daily quota remains deterministic even if the minute changes.
  UPDATE public.assistant_quota SET hits=100 WHERE scope='user:' || a::text AND bucket='day';
  IF public.reserve_assistant_quota(a) THEN RAISE EXCEPTION 'Daily quota bypass'; END IF;
  UPDATE public.assistant_quota SET hits=500 WHERE scope='global' AND bucket='day';
  IF public.reserve_assistant_quota(b) THEN RAISE EXCEPTION 'Global quota bypass'; END IF;
END $$;
ROLLBACK;
