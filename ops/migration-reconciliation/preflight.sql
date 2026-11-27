-- Read-only catalog report; never modifies production.
BEGIN READ ONLY;
SELECT id,hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at,id;
SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('telegram_alerts','worker_leases') ORDER BY table_name,ordinal_position;
SELECT conrelid::regclass,conname,convalidated,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid IN ('public.telegram_alerts'::regclass,'public.worker_leases'::regclass) ORDER BY conrelid,conname;
SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('telegram_alerts','worker_leases') ORDER BY indexname;
SELECT tablename,policyname,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname;
SELECT table_name,grantee,privilege_type FROM information_schema.table_privileges WHERE table_schema='public' AND grantee IN ('PUBLIC','anon','authenticated','service_role') ORDER BY table_name,grantee,privilege_type;
SELECT p.oid::regprocedure,p.prosecdef,p.proconfig,pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('acquire_worker_lease','release_worker_lease','review_stats');
SELECT count(*) AS active_leases FROM public.worker_leases WHERE locked_until >= clock_timestamp();
SELECT count(*) AS record_count FROM public.records;
COMMIT;
