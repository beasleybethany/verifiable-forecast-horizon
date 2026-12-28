BEGIN;
DO $$
BEGIN
  IF has_table_privilege('anon','public.horizon_telegram_updates','SELECT') OR
     has_table_privilege('authenticated','public.horizon_telegram_updates','INSERT') OR
     has_function_privilege('anon','public.reserve_horizon_telegram_update(bigint,text)','EXECUTE') OR
     has_function_privilege('authenticated','public.reserve_horizon_telegram_update(bigint,text)','EXECUTE') OR
     NOT has_function_privilege('service_role','public.reserve_horizon_telegram_update(bigint,text)','EXECUTE') THEN
    RAISE EXCEPTION 'private Telegram replay ledger privilege regression';
  END IF;
  IF public.reserve_horizon_telegram_update(100001,'help') <> 'reserved' OR
     public.reserve_horizon_telegram_update(100001,'help') <> 'duplicate' THEN
    RAISE EXCEPTION 'reservation is not unique';
  END IF;
  PERFORM public.reserve_horizon_telegram_update(100002,'status');
  PERFORM public.reserve_horizon_telegram_update(100003,'signal');
  PERFORM public.reserve_horizon_telegram_update(100004,'results');
  PERFORM public.reserve_horizon_telegram_update(100005,'misses');
  IF public.reserve_horizon_telegram_update(100006,'test') <> 'rate_limited' OR
     public.reserve_horizon_telegram_update(100006,'test') <> 'duplicate' THEN
     RAISE EXCEPTION 'rate limit or durable duplicate protection failed';
  END IF;
  IF (SELECT count(*) FROM public.horizon_telegram_updates) <> 6 THEN RAISE EXCEPTION 'ledger count mismatch'; END IF;
  BEGIN
    PERFORM public.reserve_horizon_telegram_update(100007,'trade');
    RAISE EXCEPTION 'invalid command was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='invalid command was accepted' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;
