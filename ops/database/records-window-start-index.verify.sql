-- REVIEW ONLY: read-only pre/post evidence; no migration statements.
-- Use once at the approved maintenance boundary, not scheduled polling.
SELECT statement_timestamp() AS checked_at,
 pg_relation_size('public.records') AS heap_bytes,
 pg_indexes_size('public.records') AS indexes_bytes,
 pg_total_relation_size('public.records') AS table_bytes,
 pg_database_size(current_database()) AS database_bytes;

-- A collision, invalid/unready index, or already equivalent valid leading key
-- must be interpreted before building anything. IF NOT EXISTS is not a proof.
SELECT t.oid::regclass AS indexed_table,i.oid::regclass AS index_name,
 x.indisvalid,x.indisready,x.indislive,pg_get_indexdef(i.oid) AS definition,
 pg_relation_size(i.oid) AS size_bytes
FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid
WHERE x.indrelid='public.records'::regclass OR i.oid=to_regclass('public.records_window_start_idx')
ORDER BY index_name;
SELECT to_regclass('public.records_window_start_idx') AS candidate_name_exists;

-- Aggregate lock state only, no query text, session identifiers or credentials.
SELECT mode,granted,count(*) AS n FROM pg_locks
WHERE relation='public.records'::regclass GROUP BY mode,granted ORDER BY mode,granted;

-- Same historical receipt queries, no predicates added or altered. ANALYZE here
-- executes only these bounded SELECTs to measure their actual plan.
EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
SELECT asset,ticker,kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256
FROM public.records
WHERE window_start='2027-01-02 08:30:00+00'::timestamptz AND kind IN ('prediction','paper') AND minute<=3 LIMIT 6;
EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
SELECT asset,ticker,kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256
FROM public.records
WHERE window_start='2027-01-02 09:00:00+00'::timestamptz AND kind IN ('prediction','paper') AND minute<=12 LIMIT 26;

-- Same immutable captured receipt cohort before/after. No public row payload.
-- Ignore unrelated new scheduled rows; a changed cohort requires explanation.
SELECT window_start,minute,count(*) AS rows,
 md5(string_agg(md5(jsonb_build_array(id,asset,ticker,kind,minute,extract(epoch from window_start),
 extract(epoch from window_end),extract(epoch from scheduled_at),extract(epoch from captured_at),missed,reference,rules_sha256)::text),',' ORDER BY id)) AS captured_receipt_md5
FROM public.records WHERE window_start IN ('2027-01-02 08:30:00+00'::timestamptz,'2027-01-02 09:00:00+00'::timestamptz)
AND kind IN ('prediction','paper') GROUP BY window_start,minute ORDER BY window_start,minute;

-- Always verify invariants, not equal global row counts while legitimate capture runs.
SELECT count(*) AS duplicate_checkpoint_keys FROM (
 SELECT ticker,minute,kind FROM public.records GROUP BY ticker,minute,kind HAVING count(*)>1
) d;
SELECT count(*) AS missed_non_null_probabilities FROM public.records
WHERE missed AND (probability IS NOT NULL OR p_up_baseline IS NOT NULL OR p_up_calibrated IS NOT NULL);
SELECT rowsecurity AS records_rls_enabled FROM pg_tables WHERE schemaname='public' AND tablename='records';
SELECT count(*) AS public_write_grants FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='records' AND grantee IN ('anon','authenticated','PUBLIC')
AND privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES');
