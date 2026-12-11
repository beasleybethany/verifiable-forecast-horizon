---
name: forecast-quant
description: Use for probability models, calibration, backtesting and research signal quality.
metadata:
  lovable-added-by: "B Be"
  lovable-added-at: "2026-12-11"
---
# forecast-quant

Keep forecast.ts pure. Predict actual contract settlement, verify strike, tie rules and source. Compare simple baselines with distance-to-strike, realized volatility, microprice, orderbook/trade imbalance and regime features. Use point-in-time features, purged chronological walk-forward splits, no future leakage, realistic executable quotes, fees and slippage. Report Brier score, log loss, calibration, sample size, confidence intervals, coverage, net paper PnL and baseline comparisons. Account for correlated windows and multiple testing. Use shadow models; no automatic promotion or threshold changes. Minimum gates are eligibility, not proof of profitability.

## Shared invariants
Read AGENTS.md and current project state first. GitHub is the sole code authority; Lovable Chat is diagnostic only. Preserve forecast-doctor and all existing gates: >=40 closed validation windows, >=57% win rate, nonnegative paper PnL after fees, >=0.065 net edge, 3:00–5:30 remaining, verified rulesSha256, two independent fresh spot feeds and valid candle/quote evidence. Missing or conflicting evidence means NO SIGNAL. LIVE_EXECUTION_ENABLED remains false; no live/demo orders. Never expose secrets, change credentials, migrate, deploy, bypass reviews or perform destructive operations without applicable authorization. Use bounded work, reuse evidence, avoid duplicate repairs and coordinate existing Forecast Reliability Watch. Report UTC timestamps, exact sanitized checks, SHA/PR, tests, blockers and next action; distinguish verified from unverified.
