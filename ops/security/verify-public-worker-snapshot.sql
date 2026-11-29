BEGIN;
-- Exercise the real writer role, not only the superuser.
SET LOCAL ROLE service_role;
DO $$
DECLARE first_id bigint; second_id bigint; snap jsonb;
BEGIN
  IF has_table_privilege('anon','public.worker_runs','SELECT') OR has_table_privilege('authenticated','public.worker_runs','SELECT') THEN RAISE EXCEPTION 'raw worker logs readable'; END IF;
  IF has_column_privilege('anon','public.public_worker_snapshot','source_run_id','SELECT') OR has_column_privilege('authenticated','public.public_worker_snapshot','source_run_id','SELECT') THEN RAISE EXCEPTION 'private source identifier readable'; END IF;
  IF has_table_privilege('anon','public.public_worker_snapshot','INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','public.public_worker_snapshot','INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'public mutation allowed'; END IF;
  IF has_function_privilege('anon','public.project_scheduled_worker_snapshot()','EXECUTE') OR has_function_privilege('authenticated','public.project_scheduled_worker_snapshot()','EXECUTE') THEN RAISE EXCEPTION 'public trigger invocation allowed'; END IF;
  INSERT INTO public.worker_runs(task,trigger,started_at,ok,steps,error) VALUES('ingest','scheduled-http',now(),true,'{"secret":"PRIVATE"}','PRIVATE');
  IF EXISTS(SELECT 1 FROM public.public_worker_snapshot) THEN RAISE EXCEPTION 'unrelated stage projected'; END IF;
  INSERT INTO public.worker_runs(task,trigger,started_at,ok) VALUES('checkpoint','scheduled-http',now()-interval '1 minute',null) RETURNING id INTO first_id;
  INSERT INTO public.worker_runs(task,trigger,started_at,ok) VALUES('checkpoint','scheduled-http',now(),null) RETURNING id INTO second_id;
  UPDATE public.worker_runs SET ok=true,finished_at=now(),steps='{"result":{"minuteSignals":[{"asset":"BTC","ticker":"KXBTC15M-TEST","scheduledAt":1795824000000,"observedAt":1795824001000,"windowEnd":1795824900000,"pUp":0.7,"signal":"NO SIGNAL","quality":"HIGH","researchOnly":true,"reason":"PRIVATE","secret":"PRIVATE"}],"private":"PRIVATE"}}' WHERE id=second_id;
  UPDATE public.worker_runs SET ok=false,finished_at=now(),error='PRIVATE' WHERE id=first_id;
  SELECT minute_signals INTO snap FROM public.public_worker_snapshot WHERE id;
  IF snap IS NULL OR snap->0->>'pUp' IS DISTINCT FROM '0.7' OR snap::text LIKE '%PRIVATE%' OR jsonb_array_length(snap)<>1 THEN RAISE EXCEPTION 'invalid projection %',snap; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.public_worker_snapshot WHERE id AND source_run_id=second_id AND ok) THEN RAISE EXCEPTION 'older completion replaced latest'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT started_at,finished_at,ok,minute_signals FROM public.public_worker_snapshot WHERE id=true;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT started_at,finished_at,ok,minute_signals FROM public.public_worker_snapshot WHERE id=true;
RESET ROLE;
UPDATE public.worker_runs SET ok=false,finished_at=now() WHERE id=(SELECT source_run_id FROM public.public_worker_snapshot);
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.public_worker_snapshot WHERE ok=false AND minute_signals='[]') THEN RAISE EXCEPTION 'failed run exposed signals'; END IF; END $$;
ROLLBACK;
