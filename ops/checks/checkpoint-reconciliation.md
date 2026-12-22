# Checkpoint reconciliation

Read-only, standard-library helper. Do not commit real exports. Run from ops/checks:

```
python -m unittest -v test_reconcile_checkpoints
python reconcile_checkpoints.py /path/to/fresh.csv --start <first-window-end-ISO> --end <last-window-end-ISO> --as-of <export-time-ISO> --dashboard-prediction-missed <same-filter-count> --dashboard-paper-missed <same-filter-count>
```

Use four fully closed windows for one-hour verification, and the same asset/date scope for dashboard counts. A missing slot is not a marked miss; open-window absences remain pending. The script rejects duplicate canonical keys and unexpected kind/mark pairs, excludes rows captured at or after the export cutoff (matching SQL), and counts missing whole windows explicitly. Legacy exports without a kind column report how many slot kinds were inferred from the scheduled mark. Rows with missing or invalid capture time are reported separately as unknown and are not counted as recorded at the cutoff or as absent slots. The export adds kind and a sanitized recorded decision/timing reason without exposing raw internal data. For historical marked misses, upstream cause remains unverified rather than falsely attributing them to rate limits or provider faults. A nonempty reason is not proof of a specific root cause. The underlying worker ledger and timestamped receipts are needed to establish that. No database schema, scheduling, fees, eligibility, or order execution changes.

Run `checkpoint-edge-reconciliation.sql` read-only in the authorized database for the same completed-window interval and export cutoff. The formula mirrors this deployed version's recorded fee source (verified whole-cent quadratic or default allowance), stored movement buffer, and p(YES). Compare both sides and the engine's recorded best side, distinct from the directional forecast; a positive edge on the opposite side is not a bug. A null recomputation remains unverified. When model or fee policy changes, review the audit formula against that exact version before relying on results. No authorization or gate changes.
