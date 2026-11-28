# Public worker snapshot security boundary

Before: two anonymous server functions use service_role to query private worker_runs.
After: a single read-only snapshot table populated only by the scheduled checkpoint writer. No raw steps, arbitrary errors, or internal run ID are accessible to anon/authenticated. The writer trigger is SECURITY INVOKER, source worker permissions are unchanged; the dashboard uses only publishable-key reads.

Release preconditions: reconcile the existing Drizzle ledger (three production rows versus six historical migration files), verify an actual backup and rollback, test migration and direct anon/authenticated requests in isolation, review competing 0006 migration drafts, then apply the additive migration and verify the projection is populated before deploying the readers. Do not auto-apply all missing migrations. No change to prediction thresholds or worker schedules. A failed or malformed stage projects unavailable signals rather than older predictions. The existing reader can be restored by reverting the application commit; only after readers are rolled back should a reviewed migration remove the trigger and projection table. Never delete worker_runs or historical records.

No live migration has been applied. Production verification must include a fresh scheduled checkpoint, public heartbeat, active closing estimates, raw-table denial, public write denial and Lovable security re-scan.
