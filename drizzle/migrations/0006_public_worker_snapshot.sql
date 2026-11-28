-- Public dashboard projection only. Private worker_runs remains inaccessible.
CREATE TABLE public.public_worker_snapshot (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  source_run_id bigint NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  ok boolean,
  minute_signals jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(minute_signals) = 'array' AND jsonb_array_length(minute_signals) <= 8)
);
ALTER TABLE public.public_worker_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_worker_snapshot FROM PUBLIC, anon, authenticated;
GRANT SELECT (id,started_at,finished_at,ok,minute_signals) ON public.public_worker_snapshot TO anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.public_worker_snapshot TO service_role;
CREATE POLICY "Read public worker snapshot" ON public.public_worker_snapshot FOR SELECT TO anon,authenticated USING (id = true);

-- SECURITY INVOKER: only the already-authorized worker writer can publish.
-- Enumerated text and numeric fields only; never copy arbitrary JSON or error text.
CREATE FUNCTION public.project_scheduled_worker_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE signals jsonb := '[]'::jsonb;
DECLARE raw jsonb;
BEGIN
  IF NEW.task <> 'checkpoint' OR NEW.trigger <> 'scheduled-http' THEN RETURN NEW; END IF;
  raw := NEW.steps #> '{result,minuteSignals}';
  IF NEW.ok IS TRUE AND pg_catalog.jsonb_typeof(raw) = 'array' THEN
    IF pg_catalog.jsonb_array_length(raw) <= 8 THEN
      SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'asset', v->>'asset',
        'ticker', CASE WHEN v->>'ticker' ~ '^KX(BTC|ETH|SOL|XRP|DOGE|GOLD|SILVER|WTI)15M-[A-Z0-9-]{1,100}$' THEN v->>'ticker' ELSE NULL END,
        'scheduledAt', v->'scheduledAt',
        'observedAt', CASE WHEN pg_catalog.jsonb_typeof(v->'observedAt')='number' THEN v->'observedAt' ELSE NULL END,
        'windowEnd', CASE WHEN pg_catalog.jsonb_typeof(v->'windowEnd')='number' THEN v->'windowEnd' ELSE NULL END,
        'pUp', CASE WHEN pg_catalog.jsonb_typeof(v->'pUp')='number' THEN v->'pUp' ELSE NULL END,
        'signal', CASE WHEN v->>'signal' IN ('NO SIGNAL','NO EDGE','ENTER YES','ENTER NO') THEN v->>'signal' ELSE 'NO SIGNAL' END,
        'quality', CASE WHEN v->>'quality' IN ('HIGH','MEDIUM','LOW') THEN v->>'quality' ELSE 'LOW' END,
        'researchOnly', CASE WHEN pg_catalog.jsonb_typeof(v->'researchOnly')='boolean' THEN v->'researchOnly' ELSE 'true'::jsonb END,
        'reason', CASE WHEN v->>'reason' IN (
          'Current market or evidence unavailable','No independent spot feed configured',
          'Forecast unavailable: current evidence did not pass validation',
          'Additional minute · research estimate only; not a validated entry',
          'Fees not verified','Model not validated','Existing entry gates passed',
          'Existing safety or entry-window gates withheld an entry',
          'Forecast unavailable: model or feature error'
        ) THEN v->>'reason' ELSE 'Research evidence unavailable' END
      )), '[]'::jsonb) INTO signals
      FROM pg_catalog.jsonb_array_elements(raw) AS x(v)
      WHERE pg_catalog.jsonb_typeof(v)='object'
        AND v->>'asset' IN ('BTC','ETH','SOL','XRP','DOGE','GOLD','SILVER','OIL')
        AND pg_catalog.jsonb_typeof(v->'scheduledAt')='number';
    END IF;
  END IF;
  INSERT INTO public.public_worker_snapshot AS s(id,source_run_id,started_at,finished_at,ok,minute_signals)
    VALUES(true,NEW.id,NEW.started_at,NEW.finished_at,NEW.ok,signals)
    ON CONFLICT(id) DO UPDATE SET source_run_id=excluded.source_run_id,
      started_at=excluded.started_at,finished_at=excluded.finished_at,ok=excluded.ok,minute_signals=excluded.minute_signals
    WHERE (excluded.started_at,excluded.source_run_id) >= (s.started_at,s.source_run_id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.project_scheduled_worker_snapshot() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.project_scheduled_worker_snapshot() TO service_role;
CREATE TRIGGER project_scheduled_worker_snapshot
AFTER INSERT OR UPDATE OF finished_at,ok,steps ON public.worker_runs
FOR EACH ROW EXECUTE FUNCTION public.project_scheduled_worker_snapshot();
