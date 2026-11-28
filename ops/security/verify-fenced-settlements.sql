BEGIN;
ALTER TABLE public.oracle_audit ADD CONSTRAINT ci_fail_audit CHECK(source_url<>'ci-fail');
SET LOCAL ROLE service_role;
DO $$
DECLARE token uuid; successor uuid; rid uuid; second_id uuid; u jsonb; a jsonb; w jsonb; h text:=repeat('a',64);
  t timestamptz:=date_trunc('minute',clock_timestamp())-interval '1 hour';
BEGIN
  IF has_function_privilege('anon','public.persist_worker_settlements(uuid,jsonb,jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.persist_worker_settlements(uuid,jsonb,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'client can settle'; END IF;
  token:=public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  INSERT INTO public.records(ticker,asset,minute,window_start,window_end,scheduled_at,captured_at,model_version,reference,rules_sha256)
    VALUES ('CI-SETTLE','BTC',3,t,t+interval '15 minutes',t+interval '3 minutes',t+interval '3 minutes','ci',100,h) RETURNING id INTO rid;
  INSERT INTO public.records(ticker,asset,minute,window_start,window_end,scheduled_at,captured_at,model_version,reference,rules_sha256)
    VALUES ('CI-SETTLE','BTC',6,t,t+interval '15 minutes',t+interval '6 minutes',t+interval '6 minutes','ci',100,h) RETURNING id INTO second_id;
  u:=jsonb_build_array(jsonb_build_object('id',rid,'official_result','YES','official_direction','UP','settled_at',clock_timestamp()));
  a:=jsonb_build_array(jsonb_build_object('ticker','CI-SETTLE','source_url','https://example.invalid/ci','result','YES','rules_sha256',h,'response',jsonb_build_object('ticker','CI-SETTLE','result','yes','status','finalized','market_type','binary')));
  w:=jsonb_build_array(jsonb_build_object('ticker','CI-SETTLE','asset','BTC','series','KXBTC15M','open_time',t,'close_time',t+interval '15 minutes','strike',100,'result','yes','expiration_value',101,'yes_direction','UP','rules_sha256',h));
  BEGIN
    PERFORM public.persist_worker_settlements(gen_random_uuid(),u,a,w);
    RAISE EXCEPTION 'wrong owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  BEGIN
    PERFORM public.persist_worker_settlements(token,u,'[]'::jsonb,w);
    RAISE EXCEPTION 'missing audit accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.persist_worker_settlements(token,u,jsonb_set(a,'{0,source_url}','"ci-fail"'),w);
    RAISE EXCEPTION 'failed audit committed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT official_result FROM public.records WHERE id=rid)<>'PENDING' OR EXISTS(SELECT 1 FROM public.kalshi_windows WHERE ticker='CI-SETTLE') THEN RAISE EXCEPTION 'partial settlement committed'; END IF;
  IF public.persist_worker_settlements(token,u,a,w)<>1 THEN RAISE EXCEPTION 'settlement count incorrect'; END IF;
  IF public.persist_worker_settlements(token,u,a,w)<>0 THEN RAISE EXCEPTION 'retry count incorrect'; END IF;
  IF (SELECT count(*) FROM public.oracle_audit WHERE ticker='CI-SETTLE')<>1 THEN RAISE EXCEPTION 'duplicate audit'; END IF;
  u:=jsonb_set(u,'{0,id}',to_jsonb(second_id));
  BEGIN
    PERFORM public.persist_worker_settlements(token,u,a,jsonb_set(w,'{0,expiration_value}','102'));
    RAISE EXCEPTION 'conflicting window accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF (SELECT official_result FROM public.records WHERE id=second_id)<>'PENDING' THEN RAISE EXCEPTION 'conflicting window committed'; END IF;
  UPDATE public.worker_leases SET locked_until=now()-interval '1 second' WHERE name='kalshi-desk-minute-worker';
  BEGIN
    PERFORM public.persist_worker_settlements(token,u,a,w);
    RAISE EXCEPTION 'expired owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  successor:=public.acquire_worker_lease('kalshi-desk-minute-worker',180);
  BEGIN
    PERFORM public.persist_worker_settlements(token,u,a,w);
    RAISE EXCEPTION 'old owner accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  IF successor IS NULL OR public.persist_worker_settlements(successor,u,a,w)<>1 THEN RAISE EXCEPTION 'successor failed'; END IF;
  IF (SELECT count(*) FROM public.oracle_audit WHERE ticker='CI-SETTLE')<>1 THEN RAISE EXCEPTION 'duplicate audit on second checkpoint'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
