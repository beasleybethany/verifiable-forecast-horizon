# Checkpoint reconciliation

Read-only, standard-library helper. Do not commit real exports. Run from ops/checks:

```
python -m unittest -v test_reconcile_checkpoints
python reconcile_checkpoints.py /path/to/fresh.csv --start <first-window-end-ISO> --end <last-window-end-ISO> --as-of <export-time-ISO> --dashboard-prediction-missed <same-filter-count> --dashboard-paper-missed <same-filter-count>
```

Use four fully closed windows for one-hour verification, and the same asset/date scope for dashboard counts. A missing slot is not a marked miss; open-window absences remain pending. The script rejects duplicate canonical keys and counts missing whole windows explicitly. The export adds kind and a sanitized recorded decision/timing reason without exposing raw internal data. For historical marked misses, upstream cause remains unverified rather than falsely attributing them to rate limits or provider faults. A nonempty reason is not proof of a specific root cause. The underlying worker ledger and timestamped receipts are needed to establish that. No database schema, scheduling, fees, eligibility, or order execution changes.
