---
name: forecast-data
description: Use for stale candles, exchange feeds, ingestion, rate limits and historical recovery.
metadata:
  lovable-added-by: "B Be"
  lovable-added-at: "2026-12-11"
---
# forecast-data

Inspect existing spot.server.ts and ingest.server.ts before changes. Check BTC ETH SOL XRP DOGE per provider and asset. Require closed 1m candles under 2 minutes old and existing continuity requirements. Preserve source provenance, UTC timestamps, unique keys and idempotency. Exclude unfinished Kraken OHLC entry; respect 720-candle limit and API errors. Separate current freshness from bounded historical backfill. Isolate Coinbase 429 and persistent Retry-After cooldown from Kraken and unrelated assets. Never count fallback as two feeds. Test gaps, duplicates, ordering, partial responses, cooldown, restart and concurrency. Verify stored candles and successful scheduled ingestion, not just upstream responses.

## Shared invariants
Read AGENTS.md and current project state first. GitHub is the sole code authority; Lovable Chat is diagnostic only. Preserve forecast-doctor and all existing gates: >=40 closed validation windows, >=57% win rate, nonnegative paper PnL after fees, >=0.065 net edge, 3:00–5:30 remaining, verified rulesSha256, two independent fresh spot feeds and valid candle/quote evidence. Missing or conflicting evidence means NO SIGNAL. LIVE_EXECUTION_ENABLED remains false; no live/demo orders. Never expose secrets, change credentials, migrate, deploy, bypass reviews or perform destructive operations without applicable authorization. Use bounded work, reuse evidence, avoid duplicate repairs and coordinate existing Forecast Reliability Watch. Report UTC timestamps, exact sanitized checks, SHA/PR, tests, blockers and next action; distinguish verified from unverified.
