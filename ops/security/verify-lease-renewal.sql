BEGIN;
DO $$
DECLARE token uuid; successor uuid; before_expiry timestamptz; after_expiry timestamptz;
BEGIN
  IF has_function_privilege('anon','public.renew_worker_lease(text,uuid,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.renew_worker_lease(text,uuid,integer)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.renew_worker_lease(text,uuid,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'unexpected renewal RPC grants';
  END IF;
  token := public.acquire_worker_lease('ci-renewal', 1);
  IF token IS NULL THEN RAISE EXCEPTION 'acquisition failed'; END IF;
  SELECT locked_until INTO before_expiry FROM public.worker_leases WHERE name='ci-renewal';
  IF public.renew_worker_lease('ci-renewal',gen_random_uuid(),180) OR
     public.renew_worker_lease('ci-renewal',token,0) OR
     public.renew_worker_lease('ci-renewal',token,301) OR
     public.renew_worker_lease('ci-renewal',NULL,180) THEN RAISE EXCEPTION 'invalid renewal accepted'; END IF;
  IF NOT public.renew_worker_lease('ci-renewal',token,180) THEN RAISE EXCEPTION 'valid renewal rejected'; END IF;
  SELECT locked_until INTO after_expiry FROM public.worker_leases WHERE name='ci-renewal';
  IF after_expiry <= before_expiry THEN RAISE EXCEPTION 'lease did not extend'; END IF;
  UPDATE public.worker_leases SET locked_until=clock_timestamp()-interval '1 second' WHERE name='ci-renewal';
  IF public.renew_worker_lease('ci-renewal',token,180) THEN RAISE EXCEPTION 'expired lease revived'; END IF;
  -- Original acquisition uses transaction time; force expiration before that time too.
  UPDATE public.worker_leases SET locked_until=now()-interval '1 second' WHERE name='ci-renewal';
  successor := public.acquire_worker_lease('ci-renewal',180);
  IF successor IS NULL OR successor=token OR public.renew_worker_lease('ci-renewal',token,180) THEN
    RAISE EXCEPTION 'successor fencing failed';
  END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE token uuid;
BEGIN
  token := public.acquire_worker_lease('ci-service-renewal',180);
  IF token IS NULL OR NOT public.renew_worker_lease('ci-service-renewal',token,180) THEN
    RAISE EXCEPTION 'service role could not renew';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
