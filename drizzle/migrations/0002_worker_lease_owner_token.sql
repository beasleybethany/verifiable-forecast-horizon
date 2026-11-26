-- Add atomic per-invocation fencing to the independent worker lease.
-- Existing deployments retain the boolean lease RPC until this migration is applied.
ALTER TABLE public.worker_leases
  ADD COLUMN owner_token uuid;

CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_name text, p_ttl_seconds integer)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_token uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.worker_leases (name, locked_until, owner_token)
  VALUES (p_name, now() + make_interval(secs => GREATEST(1, p_ttl_seconds)), v_owner_token)
  ON CONFLICT (name) DO UPDATE
    SET locked_until = EXCLUDED.locked_until,
        owner_token = EXCLUDED.owner_token
    WHERE public.worker_leases.locked_until < now()
  RETURNING owner_token INTO v_owner_token;

  -- No returned row means another worker still owns an unexpired lease.
  RETURN v_owner_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_worker_lease(p_name text, p_owner_token uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released integer;
BEGIN
  UPDATE public.worker_leases
  SET locked_until = now(), owner_token = NULL
  WHERE name = p_name AND owner_token = p_owner_token;

  GET DIAGNOSTICS v_released = ROW_COUNT;
  RETURN v_released = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.acquire_worker_lease(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_worker_lease(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(text, uuid) TO service_role;
