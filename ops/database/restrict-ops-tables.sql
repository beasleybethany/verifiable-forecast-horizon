-- Make internal ops tables server-only (read via service role in server functions).
DROP POLICY IF EXISTS "Model events are publicly readable" ON public.model_events;
DROP POLICY IF EXISTS "Settlement evidence is publicly readable" ON public.oracle_audit;
DROP POLICY IF EXISTS "Data quality is publicly readable" ON public.data_quality;
DROP POLICY IF EXISTS "Drift alerts are publicly readable" ON public.drift_alerts;
DROP POLICY IF EXISTS "Incidents are publicly readable" ON public.incidents;
REVOKE ALL ON public.model_events, public.oracle_audit, public.data_quality, public.drift_alerts, public.incidents FROM anon, authenticated;
GRANT ALL ON public.model_events, public.oracle_audit, public.data_quality, public.drift_alerts, public.incidents TO service_role;
-- Rollback: recreate each "... publicly readable" SELECT policy USING (true) TO anon, authenticated and GRANT SELECT to anon, authenticated.
