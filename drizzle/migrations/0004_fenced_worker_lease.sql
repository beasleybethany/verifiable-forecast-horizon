-- Add a per-invocation owner token so an expired worker cannot release a successor's lease.
ALTER TABLE public.worker_leases
  ADD COLUMN owner_token uuid;

DROP FUNCTION IF EXISTS public.acquire_worker_lease(text, integer);

CREATE FUNCTION public.acquire_worker_lease(p_name text, p_ttl_seconds integer)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH lease_token AS (
    SELECT pg_catalog.gen_random_uuid() AS token
  ),
  acquired AS (
    INSERT INTO public.worker_leases (name, locked_until, owner_token)
    SELECT p_name, pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds), token
    FROM lease_token
    ON CONFLICT (name) DO UPDATE
      SET locked_until = EXCLUDED.locked_until,
          owner_token = EXCLUDED.owner_token
      WHERE public.worker_leases.locked_until < pg_catalog.now()
    RETURNING owner_token
  )
  SELECT owner_token FROM acquired;
$$;

CREATE OR REPLACE FUNCTION public.release_worker_lease(p_name text, p_owner_token uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH released AS (
    UPDATE public.worker_leases
       SET locked_until = pg_catalog.now(), owner_token = NULL
     WHERE name = p_name AND owner_token = p_owner_token
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM released);
$$;

REVOKE ALL ON FUNCTION public.acquire_worker_lease(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_worker_lease(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(text, uuid) TO service_role;
