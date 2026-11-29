BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE token uuid; successor uuid; c jsonb; w jsonb; result jsonb;
  t timestamptz:=date_trunc('minute',clock_timestamp())-interval '1 hour';
BEGIN
  IF has_function_privilege('anon','public.persist_worker_ingestion(uuid,jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.persist_worker_ingestion(uuid,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'client can ingest'; END IF;
  token:=public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  c:=jsonb_build_array(jsonb_build_object('asset','BTC','source','ci-ingestion','t',t,'o',100,'h',102,'l',99,'c',101,'v',10));
  w:=jsonb_build_array(jsonb_build_object('ticker','CI-INGEST','asset','BTC','series','KXBTC15M','open_time',t,'close_time',t+interval '15 minutes','strike',100,'result','yes','expiration_value',101,'yes_direction','UP','rules_sha256',repeat('a',64)));
  BEGIN
    PERFORM public.persist_worker_ingestion(gen_random_uuid(),c,w);
    RAISE EXCEPTION 'wrong owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  BEGIN
    PERFORM public.persist_worker_ingestion(token,c,jsonb_set(w,'{0,series}','null'));
    RAISE EXCEPTION 'invalid window accepted';
  EXCEPTION WHEN not_null_violation THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public.candles WHERE source='ci-ingestion') THEN RAISE EXCEPTION 'partial ingestion committed'; END IF;
  result:=public.persist_worker_ingestion(token,c,w);
  IF result<>'{"candles":1,"windows":1}'::jsonb THEN RAISE EXCEPTION 'unexpected counts %',result; END IF;
  result:=public.persist_worker_ingestion(token,jsonb_set(c,'{0,c}','999'),w);
  IF result<>'{"candles":0,"windows":0}'::jsonb OR (SELECT candles.c FROM public.candles WHERE source='ci-ingestion')<>101 THEN RAISE EXCEPTION 'duplicate changed history'; END IF;
  UPDATE public.worker_leases SET locked_until=now()-interval '1 second' WHERE name='kalshi-desk-minute-worker';
  BEGIN
    PERFORM public.persist_worker_ingestion(token,c,w);
    RAISE EXCEPTION 'expired owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  successor:=public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  BEGIN
    PERFORM public.persist_worker_ingestion(token,c,w);
    RAISE EXCEPTION 'old owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  result:=public.persist_worker_ingestion(successor,'[]',jsonb_set(w,'{0,ticker}','"CI-INGEST-2"'));
  IF result<>'{"candles":0,"windows":1}'::jsonb THEN RAISE EXCEPTION 'successor write failed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
