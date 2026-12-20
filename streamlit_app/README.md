# Horizon Observatory: research-only web desk

This branch contains a multi-page Streamlit research interface for the existing Horizon project. It is a separate read-only app; the current Lovable/production app, its database, workers, credentials, and deployment are unchanged.

## Run locally

From the repository root:

```powershell
python -m pip install -r streamlit_app/requirements.txt
python -m streamlit run streamlit_app/app.py
```

Select **Refresh public data** for one snapshot or enable optional 30-second updates for the sidebar scope. Overview, Research Desk and Data Quality recalculate freshness and timing each second while connected. The 4-second critical quote limit still applies between requests. Slow requests can delay the next render. A new contract must be observed before the next countdown starts. The timer cannot validate a forecast or collect evidence after the session closes.

## Target behavior and acceptance criteria

These are release requirements. The current Python screen covers only part of them.

- Keep a single independent, mobile-friendly research desk with Central time, compact dark panels, accessible charts and clear loading, unavailable, stale and error states. Maintain the local desktop path alongside the independent web deployment.
- Follow active 15-minute BTC, ETH, SOL, XRP and DOGE contracts. Verify exact ticker, strike precision, expiry, YES direction, approved settlement rule, benchmark and tie handling. Keep commodities disabled pending verified support.
- Show timestamped exchange and order-book evidence, feed age, disagreement, liquidity, spread and costs. Distinguish Coinbase/Kraken/Bitstamp spot observations and auxiliary feeds from the official settlement reference. Require 61 valid consecutive closed one-minute candles and reject stale training inputs.
- Show UP, DOWN or NO SIGNAL with calibrated YES/NO probability, uncertainty, model version, net edge and plain-language reasons. Preserve all existing gates including 3:00–5:30 remaining, at least 6.5 percentage points after costs and the kill switch. Never infer permission from the clock.
- A separate authenticated worker must capture elapsed minutes 3, 6, 9 and 12. Track 13 and 14 separately. Log scheduled and actual times, latency, source evidence, estimates and reasons. Record missed checkpoints honestly. Use bounded retries, cooldowns, deduplication, gap repair and independent stage health.
- Keep immutable research history, an isolated paper journal, official settlement reconciliation and reproducible walk-forward comparisons against a baseline. Report sample counts, calibration, Brier score, log loss, drift and realistic costs. No invented predictions, performance or fills. Keep real and demo execution disabled.
- Cover command center, live markets, prediction engine, minute analysis, track record, research lab, paper expected value, evidence archive, system health, evidence-grounded research assistant, private alerts, methodology, settings and owner administration. Keep administrative data and credentials server-side. Verify private phone notifications independently.
- Require green repository checks and desktop/mobile smoke tests. Verify scheduled collection with the browser closed, settlement and model validation before calling signals ready. Keep the existing deployment available for rollback.

## Pages

- **Overview:** compact status for snapshots collected during the current browser session.
- **Research Desk:** one asset's open 15-minute contract and public spot observations.
- **Data Quality:** spot-feed freshness, exchange timestamps, spreads, closed candle continuity, and template checks.
- **Model & Signals:** configured project gates and explicit status of integrations that are still missing.
- **Live Readiness:** the supplied live-trading gate statuses; execution remains disabled.
- **History:** a temporary list of refresh requests; it is not a prediction journal.
- **Reliability:** explains that the existing worker, database health, and settlement records are not connected to this app.
- **Safeguards:** confirms the app has no order, portfolio, balance, or private-key capability.

Choose one asset or all five: BTC, ETH, SOL, XRP, and DOGE. GOLD, SILVER, and OIL remain disabled until their rules and feeds are verified.

## Fail-closed research status

The app always displays **NO SIGNAL**. It checks public spot observations against the four-second critical-feed limit, requires a recent contiguous lookback of closed one-minute candles, checks that a unique currently open 15-minute Kalshi market can be identified, and shows the configured 3:00–5:30 remaining-time and 6.5 percentage-point net-edge requirements.

Passing those data checks does not produce a forecast. The repository's validated walk-forward model, independently verified fee calculation, approved contract-rules hash registry, Kalshi quote-age verification, worker health, persistent prediction history, and official settlement grading are not connected here. Missing, stale, or unverified evidence cannot qualify a signal. Kalshi REST prices are shown only as unverified public observations.

The **Live Readiness** page reproduces the owner-provided gate statuses: all live-trading gates remain **NOT VERIFIED**, and the research edge is **UNPROVEN**. This is documentation, not live operational telemetry.

## Security and deployment status

The app sends unauthenticated public GET requests only to Coinbase, Kraken, Bitstamp, and Kalshi, with request timeouts, response-size limits, and redirect-host checks. It does not read API keys, user portfolios, or balances; write to a database; submit or cancel orders; simulate orders; or trade live.

This app has not been deployed. The repository is public, so do not add secrets or private data. Before choosing a public hosting target, review its app visibility and confirm the repository's intended audience. Deployment, production integration, and any replacement of the current site require separate verification.
