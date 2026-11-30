-- Targeted critical security repair; no changes to research data or scoring.
DROP POLICY IF EXISTS "Prediction log is publicly readable" ON public.records;
DROP POLICY IF EXISTS "Error registry is publicly readable" ON public.error_logs;
DROP POLICY IF EXISTS "Validation runs are publicly readable" ON public.validation_runs;
DROP POLICY IF EXISTS "Research reviews are publicly readable" ON public.research_reviews;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.validation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_reviews ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON public.records, public.error_logs, public.validation_runs, public.research_reviews FROM PUBLIC, anon, authenticated;

-- Reject unexpected inherited or column grants instead of silently claiming success.
DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['records','error_logs','validation_runs','research_reviews'] LOOP
    IF has_any_column_privilege('anon','public.' || target,'SELECT')
       OR has_any_column_privilege('authenticated','public.' || target,'SELECT')
       OR NOT has_table_privilege('service_role','public.' || target,'SELECT') THEN
      RAISE EXCEPTION 'Unexpected read privileges for %', target;
    END IF;
  END LOOP;
END $$;

-- Dedicated shared quota across worker instances. No prompt or research content stored.
CREATE TABLE public.assistant_quota (
  scope text NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('minute','day')),
  window_start timestamptz NOT NULL,
  hits integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (scope,bucket,window_start)
);
ALTER TABLE public.assistant_quota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_quota FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.assistant_quota TO service_role;

CREATE FUNCTION public.reserve_assistant_quota(p_subject uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  subject_key text := 'user:' || p_subject::text;
  minute_start timestamptz;
  day_start timestamptz;
  now_at timestamptz;
BEGIN
  IF p_subject IS NULL THEN RETURN false; END IF;
  -- Serialize reservations so concurrent requests cannot exceed the shared limit.
  PERFORM pg_catalog.pg_advisory_xact_lock(1487639201, 17);
  now_at := pg_catalog.clock_timestamp();
  minute_start := pg_catalog.date_trunc('minute',now_at,'UTC');
  day_start := pg_catalog.date_trunc('day',now_at,'UTC');
  DELETE FROM public.assistant_quota
    WHERE (bucket='minute' AND window_start < minute_start)
       OR (bucket='day' AND window_start < day_start);
  IF EXISTS (
    SELECT 1 FROM public.assistant_quota q
    WHERE q.scope IN ('global',subject_key)
      AND ((q.bucket='minute' AND q.window_start=minute_start)
        OR (q.bucket='day' AND q.window_start=day_start))
      AND q.hits >= CASE
        WHEN q.scope='global' AND q.bucket='minute' THEN 60
        WHEN q.scope='global' THEN 500
        WHEN q.bucket='minute' THEN 10 ELSE 100 END
  ) THEN RETURN false; END IF;
  INSERT INTO public.assistant_quota AS q(scope,bucket,window_start,hits)
    VALUES ('global','minute',minute_start,1),('global','day',day_start,1),
           (subject_key,'minute',minute_start,1),(subject_key,'day',day_start,1)
    ON CONFLICT (scope,bucket,window_start) DO UPDATE SET hits=q.hits+1;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_assistant_quota(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_assistant_quota(uuid) TO service_role;
