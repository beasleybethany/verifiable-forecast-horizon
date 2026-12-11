---
name: forecast-optimizer
description: Use for latency, database costs, storage, API budgets and engineering efficiency.
metadata:
  lovable-added-by: "B Be"
  lovable-added-at: "2026-12-11"
---
# forecast-optimizer

Measure baseline before optimizing: p50/p95 latency, worker duration, query plans, rows, storage, rate limits and credit usage where available. Prefer bounded queries, batching, indexes proposed for approval, caching with explicit freshness, idempotent writes and independent provider lanes. Avoid repeated full scans, redundant builds and unbounded retries. Check storage where measurable; target 5 GB free, stop heavy operations below 4.5 GB. Never delete evidence or weaken gates. Compare before/after with identical workload and report tradeoffs. No paid upgrades or schema changes without approval.

## Shared invariants
Read AGENTS.md and current project state first. GitHub is the sole code authority; Lovable Chat is diagnostic only. Preserve forecast-doctor and all existing gates: >=40 closed validation windows, >=57% win rate, nonnegative paper PnL after fees, >=0.065 net edge, 3:00–5:30 remaining, verified rulesSha256, two independent fresh spot feeds and valid candle/quote evidence. Missing or conflicting evidence means NO SIGNAL. LIVE_EXECUTION_ENABLED remains false; no live/demo orders. Never expose secrets, change credentials, migrate, deploy, bypass reviews or perform destructive operations without applicable authorization. Use bounded work, reuse evidence, avoid duplicate repairs and coordinate existing Forecast Reliability Watch. Report UTC timestamps, exact sanitized checks, SHA/PR, tests, blockers and next action; distinguish verified from unverified.
