# Critical security repair rollout

Scope: four existing raw research tables, authenticated assistant and a dedicated shared assistant quota. No changes to prediction, settlement, grading, trading, or historical data.

Before production: capture existing policies, grants (including column grants), RLS state, and migration history; validate public projected track record and service-role workers; run the full CI suite including ops/security/verify-critical-security.sql. Deploy the database migration before the assistant code (the assistant intentionally fails closed before its quota RPC exists). Confirm anonymous and authenticated direct reads are denied, service-role reads work, unauthenticated assistant calls never reach the AI provider, authorized calls work, and quota exhaustion blocks new calls. Re-run the Lovable scanner and smoke-test all workspaces.

Limits: fixed UTC windows, 10/minute and 100/day per verified account; 60/minute and 500/day globally. Limits count attempts, not tokens. Fixed windows can burst at boundaries. Requests are reserved before the AI gateway; failures do not refund reservations. Quota counters contain account IDs, not messages; expired buckets are deleted on the next reservation.

Rollback: keep the raw-table read protections in place. If the assistant fails, disable paid assistant access rather than restoring an unauthenticated gateway. Only after reverting/disabling all quota callers, remove the dedicated quota function/table if needed, through a reviewed forward migration. To restore any table privileges for an essential dependency, first prefer a narrowly projected server endpoint. Do not restore blanket public SELECT; use the captured before-state only for a separately reviewed recovery. No data deletion from existing research tables.

Production read-only preflight found error_logs, validation_runs and research_reviews already denied to both browser roles; records remained readable. CI must verify all four in the migration chain. Security scan and production release are not claimed by this PR.
