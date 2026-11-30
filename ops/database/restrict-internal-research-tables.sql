-- Applied to the live database on 2026-11-30 (out-of-band: the migration tool replays the
-- full journal and aborts on the already-applied 0004 owner_token change, so this change was
-- run directly with the backend SQL tool).
--
-- Effect: error_logs, validation_runs and research_reviews are no longer readable by
-- anonymous or signed-in visitors. Only the service role (the desk's own server code) can
-- read or write them. No visible screen changed: every screen already receives these
-- numbers from server-side code, never from a direct browser query.

DROP POLICY IF EXISTS "Error registry is publicly readable" ON public.error_logs;
REVOKE ALL ON public.error_logs FROM anon, authenticated;

DROP POLICY IF EXISTS "Validation runs are publicly readable" ON public.validation_runs;
REVOKE ALL ON public.validation_runs FROM anon, authenticated;

DROP POLICY IF EXISTS "Research reviews are publicly readable" ON public.research_reviews;
REVOKE ALL ON public.research_reviews FROM anon, authenticated;

-- Verification (run after applying; expect zero rows and no anon/authenticated in relacl):
--   SELECT c.relname, c.relacl::text, count(p.polname) AS policies
--   FROM pg_class c
--   JOIN pg_namespace n ON n.oid = c.relnamespace
--   LEFT JOIN pg_policy p ON p.polrelid = c.oid
--   WHERE n.nspname = 'public'
--     AND c.relname IN ('error_logs','validation_runs','research_reviews')
--   GROUP BY c.relname, c.relacl;
