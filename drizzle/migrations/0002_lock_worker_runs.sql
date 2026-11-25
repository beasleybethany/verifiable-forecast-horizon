DROP POLICY IF EXISTS "Worker runs are publicly readable" ON public.worker_runs;
REVOKE SELECT ON public.worker_runs FROM anon, authenticated;