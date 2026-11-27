-- OPERATOR-ONLY immediate rollback. Requires separate approval and maintenance window.
-- Use only if no subsequent migrations or lease-function changes occurred.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE drizzle.__drizzle_migrations, public.worker_leases, public.telegram_alerts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> 6 OR EXISTS (
    SELECT * FROM (VALUES ('61578e75d9c2798528aab453ea6903894da392a3fd96a82b03c905499807d826', 1794924347415),
      ('cbcfc84ce73b2fdd113059420a81b3c36c32c02b5ce379a18bf6c7d488912d44', 1794925878687),
      ('6d2bc12f768193bac9940cb6548f313c7db91bab7cf7dfda29ca967683f0d46c', 1795579798684),
      ('251ca6dd15640e1efc996fce3850970f11ff84851e699e0cf72462f8093256a5', 1795651200000),
      ('314494f4f051bf53c96b258cf025c93c355d7d1891fe07555bdee169651313a9', 1795713622195),
      ('e22c58aaf4f9690ad81511b3f4053aecefccaa4faffe77c8cac67d9555a15ed9', 1795816219000)) AS e(hash,created_at)
    EXCEPT SELECT hash,created_at FROM drizzle.__drizzle_migrations
  ) OR EXISTS (SELECT 1 FROM public.worker_leases WHERE locked_until >= clock_timestamp()) THEN
    RAISE EXCEPTION 'Rollback conditions not met; use a reviewed forward correction';
  END IF;
END $$;
-- Restore the observed prior function definitions only if the saved preflight
-- confirms these are the exact prior versions. Otherwise use the saved backup.
CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_name text, p_ttl_seconds integer)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH lease_token AS (
    SELECT gen_random_uuid() AS token
  ),
  acquired AS (
    INSERT INTO public.worker_leases (name, locked_until, owner_token)
    SELECT p_name, now() + make_interval(secs => p_ttl_seconds), token
    FROM lease_token
    ON CONFLICT (name) DO UPDATE
      SET locked_until = EXCLUDED.locked_until,
          owner_token = EXCLUDED.owner_token
      WHERE public.worker_leases.locked_until < now()
    RETURNING owner_token
  )
  SELECT owner_token FROM acquired;
$$;

CREATE OR REPLACE FUNCTION public.release_worker_lease(p_name text, p_owner_token uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH released AS (
    UPDATE public.worker_leases
       SET locked_until = now(), owner_token = NULL
     WHERE name = p_name AND owner_token = p_owner_token
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM released);
$$;

REVOKE ALL ON FUNCTION public.acquire_worker_lease(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_worker_lease(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(text, uuid) TO service_role;

DELETE FROM drizzle.__drizzle_migrations WHERE (hash,created_at) IN (('251ca6dd15640e1efc996fce3850970f11ff84851e699e0cf72462f8093256a5', 1795651200000),
  ('314494f4f051bf53c96b258cf025c93c355d7d1891fe07555bdee169651313a9', 1795713622195),
  ('e22c58aaf4f9690ad81511b3f4053aecefccaa4faffe77c8cac67d9555a15ed9', 1795816219000));
COMMIT;
