-- Renew only an active lease held by the supplied invocation token.
-- Expired leases cannot be resurrected by a stale worker.
CREATE OR REPLACE FUNCTION public.renew_worker_lease(p_name text, p_owner_token uuid, p_ttl_seconds integer)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH renewed AS (
    UPDATE public.worker_leases
       SET locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds)
     WHERE name = p_name
       AND owner_token = p_owner_token
       AND locked_until > pg_catalog.now()
       AND p_ttl_seconds > 0
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM renewed);
$$;

REVOKE ALL ON FUNCTION public.renew_worker_lease(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_worker_lease(text, uuid, integer) TO service_role;
