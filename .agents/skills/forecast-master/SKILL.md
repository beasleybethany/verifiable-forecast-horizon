---
name: forecast-master
description: Use to coordinate multiple Forecast specialists for a bounded end-to-end task.
metadata:
  lovable-added-by: "B Be"
  lovable-added-at: "2026-12-11"
---
# forecast-master

Read current state and select only necessary skills. Route incidents to forecast-doctor, data to forecast-data, modeling to forecast-quant, release to forecast-deploy, security to forecast-security, efficiency to forecast-optimizer and interface to forecast-ui. Prioritize P0 security then P1 reliability then P2 performance then P3 appearance. Establish one owner per task, dependencies and acceptance criteria; avoid parallel conflicting writes. Inspect existing automation and PRs. Continue independent authorized work when blocked. Consolidate evidence and handoffs; never claim specialist execution unless actually performed. Stop at authorization boundaries and report remaining work.

## Shared invariants
Read AGENTS.md and current project state first. GitHub is the sole code authority; Lovable Chat is diagnostic only. Preserve forecast-doctor and all existing gates: >=40 closed validation windows, >=57% win rate, nonnegative paper PnL after fees, >=0.065 net edge, 3:00–5:30 remaining, verified rulesSha256, two independent fresh spot feeds and valid candle/quote evidence. Missing or conflicting evidence means NO SIGNAL. LIVE_EXECUTION_ENABLED remains false; no live/demo orders. Never expose secrets, change credentials, migrate, deploy, bypass reviews or perform destructive operations without applicable authorization. Use bounded work, reuse evidence, avoid duplicate repairs and coordinate existing Forecast Reliability Watch. Report UTC timestamps, exact sanitized checks, SHA/PR, tests, blockers and next action; distinguish verified from unverified.
