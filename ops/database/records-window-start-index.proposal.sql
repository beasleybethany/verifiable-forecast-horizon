-- DRAFT / NOT APPLIED. On explicit schema approval only, execute this single
-- statement in an authorized PostgreSQL session outside any transaction.
-- Preflight name collision/validity and recoverable backup first; no blind retry.
CREATE INDEX CONCURRENTLY records_window_start_idx ON public.records USING btree (window_start);
