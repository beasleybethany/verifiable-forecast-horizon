# Migration history reconciliation (draft; operator-only)

Source baseline: `d897edc718dfe103e90b292b28aaa9022c01d284`. Read-only production inspection showed exact SHA-256 matches for journal/ledger entries 0000–0002, missing ledger entries 0003–0005, existing Telegram table and indexes, and existing lease owner-token functions with the older public search path. The review_stats body already matches 0005. Do not replay 0004 against production. The journal timestamp for 0005 is the actual merge commit time (2026-11-27T21:50:19Z), chosen for monotonic ordering. No previous migration files or hashes are changed. Existing generated snapshots end at 0002; reconcile Drizzle schema-generation metadata separately using the pinned tooling, not invented snapshots.

## Approval and preflight
- Keep this PR draft. Before a merge or production write, obtain separate owner approval and confirm a tested, restorable backup/PITR and export of the exact existing ledger, functions, grants and policies.
- Quiesce all writers (including the browser GET capture path and any cron). Confirm no active leases, no pending deployment or migration runner, and no concurrent schema work. Never enable a database rebuild.
- Run preflight.sql and compare its output to this PR; inspect administrator/column grants and function ownership as well. Verify the exact file bytes against the SHA-256 hashes in the scripts. If anything differs, stop.
- Only after review, run reconcile.sql once with psql -v ON_ERROR_STOP=1 against the specifically verified production database. It locks relevant tables, refuses unknown ledger states, checks the Telegram schema/grants and known lease/review definitions, replaces the two lease functions non-destructively, and inserts the missing history rows atomically. This is a manual operations script, not a Drizzle migration.
- Verify ledger hashes/timestamps and schema, record counts, review_stats results, worker permissions, acquisition/release behavior, and application compatibility. Do not interpret successful reconciliation as scheduler activation.
- If any assertion fails, rollback the transaction. If the committed change needs immediate rollback before further migration activity, review rollback.sql against the saved preflight, ensure exact prior lease definitions match, quiesce writes again, and obtain separate approval. After subsequent migrations, use a reviewed forward correction rather than deleting ledger history. Never remove historical research or alert rows.
- The older Lovable security drafts use conflicting 0005 filenames and must not be accepted wholesale. Security permissions and sanitized read paths belong in a separately reviewed forward migration after reconciliation.

## Isolated test
CI replays all committed migrations on PostgreSQL 15, creates a synthetic three-entry Drizzle ledger, exercises reconciliation and immediate rollback, and checks journal hashes against the actual migration files. No production connection is used.
