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
