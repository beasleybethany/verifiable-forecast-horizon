-- Additive renewal RPC; no existing lease or historical record is changed.
-- Execute as service_role with its existing table privileges; no definer escalation.
CREATE FUNCTION public.renew_worker_lease(p_name text, p_owner_token uuid, p_ttl_seconds integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  expires_at timestamptz;
  checked_at timestamptz;
BEGIN
  IF p_name IS NULL OR p_owner_token IS NULL OR p_ttl_seconds IS NULL
     OR p_ttl_seconds < 1 OR p_ttl_seconds > 300 THEN
    RETURN false;
  END IF;
  SELECT locked_until INTO expires_at FROM public.worker_leases
    WHERE name = p_name AND owner_token = p_owner_token FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Evaluate the wall clock after locking, not transaction-start time.
  checked_at := pg_catalog.clock_timestamp();
  IF expires_at IS NULL OR expires_at <= checked_at THEN RETURN false; END IF;
  UPDATE public.worker_leases SET locked_until =
    GREATEST(expires_at, checked_at + pg_catalog.make_interval(secs => p_ttl_seconds))
    WHERE name = p_name AND owner_token = p_owner_token;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.renew_worker_lease(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_worker_lease(text, uuid, integer) TO service_role;
