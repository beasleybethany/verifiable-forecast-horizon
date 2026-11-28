BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  token uuid; successor uuid; payload jsonb; quality jsonb; result jsonb;
  mark timestamptz := date_trunc('minute',clock_timestamp())-interval '1 hour';
BEGIN
  IF has_function_privilege('anon','public.persist_worker_checkpoints(uuid,jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.persist_worker_checkpoints(uuid,jsonb,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'client can invoke fenced checkpoint RPC';
  END IF;
  token := public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  IF token IS NULL THEN RAISE EXCEPTION 'test acquisition failed'; END IF;
  payload := jsonb_build_array(jsonb_build_object('ticker','CI-FENCE-1','asset','BTC','kind','prediction','minute',3,
    'window_start',mark-interval '3 minutes','window_end',mark+interval '12 minutes','scheduled_at',mark,'captured_at',mark,
    'missed',false,'signal','NO SIGNAL','model_version','ci'));
  quality := '[{"asset":"BTC","providers":[],"score":0}]'::jsonb || '[]'::jsonb;
  quality := jsonb_set(quality,'{0,at}',to_jsonb(mark));
  BEGIN
    PERFORM public.persist_worker_checkpoints(gen_random_uuid(),payload,quality);
    RAISE EXCEPTION 'wrong owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public.records WHERE ticker='CI-FENCE-1') THEN RAISE EXCEPTION 'wrong owner wrote records'; END IF;
  BEGIN
    PERFORM public.persist_worker_checkpoints(token,payload,jsonb_set(quality,'{0,providers}','null'::jsonb));
    RAISE EXCEPTION 'invalid diagnostic accepted';
  EXCEPTION WHEN not_null_violation THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public.records WHERE ticker='CI-FENCE-1') THEN RAISE EXCEPTION 'partial checkpoint transaction'; END IF;
  result := public.persist_worker_checkpoints(token,payload,quality);
  IF result <> '{"written":1,"quality":1}'::jsonb THEN RAISE EXCEPTION 'first insert counts %',result; END IF;
  result := public.persist_worker_checkpoints(token,payload,quality);
  IF result <> '{"written":0,"quality":0}'::jsonb THEN RAISE EXCEPTION 'duplicate counts %',result; END IF;
  IF (SELECT count(*) FROM public.data_quality WHERE asset='BTC' AND at=mark) <> 1 THEN RAISE EXCEPTION 'duplicate quality'; END IF;
  UPDATE public.worker_leases SET locked_until=now()-interval '1 second' WHERE name='kalshi-desk-minute-worker';
  payload := jsonb_set(payload,'{0,ticker}','"CI-FENCE-2"'::jsonb);
  BEGIN
    PERFORM public.persist_worker_checkpoints(token,payload,quality);
    RAISE EXCEPTION 'expired owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  successor := public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  IF successor IS NULL OR successor=token THEN RAISE EXCEPTION 'successor acquisition failed'; END IF;
  BEGIN
    PERFORM public.persist_worker_checkpoints(token,payload,quality);
    RAISE EXCEPTION 'old owner accepted after takeover';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public.records WHERE ticker='CI-FENCE-2') THEN RAISE EXCEPTION 'expired owner wrote records'; END IF;
  result := public.persist_worker_checkpoints(successor,payload,quality);
  IF result->>'written'<>'1' THEN RAISE EXCEPTION 'successor write failed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
