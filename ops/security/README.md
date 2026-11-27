# Research-table permission cutover (draft)

This is a stacked draft on PR #82. **Do not merge or apply until separately approved.** First reconcile the 0003–0005 history with a verified backup and maintenance window. Then deploy and verify the public read boundary in PR #83, including CSV, track record, diagnostics and mobile. Check every external API consumer and confirm service-role privileges, role inheritance, column/sequence grants and backup of current policies. Only then apply 0006.

Migration 0006 removes known unrestricted policies and client table, column and related sequence grants on the sixteen audited research tables. It preserves records and existing service-role grants. Unexpected policies or residual inherited grants abort the migration. It does not remove public access to intentionally projected research data through server functions. The existing public desk snapshot still needs a separate audit of model parameters, guard messages and provider errors; no claim that all public data paths are hardened.

Use the repository's Drizzle workflow; do not auto-run the migration before the server read boundary is deployed. No new snapshot metadata is fabricated. CI applies migrations in an isolated PostgreSQL instance and checks raw client read denial and service reads.

Rollback: before cutover, revert the draft. After applying, preserve the private policies by default and repair the public server read path forward. If emergency rollback requires restoring permissions, use the exact pre-cutover policy/grant snapshot in an approved maintenance window; never grant broad access speculatively. No table reset or record deletion.
