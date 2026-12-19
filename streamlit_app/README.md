# Horizon Observatory: research-only web desk

This branch contains a multi-page Streamlit research interface for the existing Horizon project. It is a separate read-only app; the current Lovable/production app, its database, workers, credentials, and deployment are unchanged.

## Run locally

From the repository root:

```powershell
python -m pip install -r streamlit_app/requirements.txt
python -m streamlit run streamlit_app/app.py
```

The app reads public market data on demand when **Refresh public data** is pressed. It is not a continuous service and does not run a worker in the background.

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
