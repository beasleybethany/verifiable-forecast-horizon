---
name: forecast-deploy
description: Use for release checks, GitHub PRs, Vercel and Lovable deployment drift.
metadata:
  lovable-added-by: "B Be"
  lovable-added-at: "2026-12-11"
---
# forecast-deploy

Compare main, PR head, preview, deployed SHA and worker version. Inspect existing PRs before branching; no force push. Require applicable CI, Verify, Vercel, typecheck, build and regression results for exact head. Respect approvals and branch protection. Prepare rollback and release notes. Only merge or deploy within explicit authorization. Verify published runtime, auth, worker and data freshness after release. Never infer production health from preview or green build. GitLab only if verified mirror exists.

## Shared invariants
Read AGENTS.md and current project state first. GitHub is the sole code authority; Lovable Chat is diagnostic only. Preserve forecast-doctor and all existing gates: >=40 closed validation windows, >=57% win rate, nonnegative paper PnL after fees, >=0.065 net edge, 3:00–5:30 remaining, verified rulesSha256, two independent fresh spot feeds and valid candle/quote evidence. Missing or conflicting evidence means NO SIGNAL. LIVE_EXECUTION_ENABLED remains false; no live/demo orders. Never expose secrets, change credentials, migrate, deploy, bypass reviews or perform destructive operations without applicable authorization. Use bounded work, reuse evidence, avoid duplicate repairs and coordinate existing Forecast Reliability Watch. Report UTC timestamps, exact sanitized checks, SHA/PR, tests, blockers and next action; distinguish verified from unverified.
