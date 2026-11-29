# Roadmap — Kalshi Edge Quant Desk (expanded spec)

- [x] Switch the research assistant to Lovable AI, remove provider-key routing, and verify a real preview answer.
- [ ] Delete `GEMINI_API_KEY`: the secret-deletion action was declined, so the key remains stored but unused.

- [ ] Rename to "Kalshi Edge Quant Desk", new subtitle, 4 top tabs (Live Terminal, Self-Improvement & Audit, Education & Post-Mortems, Research Reviews)
- [ ] Checkpoints at 3,5,6,7,9,11,12,13m; phases incl. Sample Checkpoints; Coinbase clock sync
- [ ] Features (sigma, mom3, mom5, RSI14, ema_gap, volratio, rem, z) + Gaussian baseline Φ(z)
- [ ] Per-asset logistic regression (C=0.5) + isotonic calibration, 5-fold walk-forward, promotion gate (Brier ≥0.002 better)
- [x] Browser forecast receives per-source age and applies the four-second critical Coinbase/Kraken feed freshness gate.
- [ ] NO SIGNAL breakers: unvalidated model, rules unverified, stale feeds, edge <5pp, live accuracy <50% (last 100, min 30), active drift alert
- [ ] Background worker every minute (around the clock): ingest candles + Kalshi settled windows, record checkpoints, settle, classify outcomes, audit, retrain, reviews; honest worker status pill
- [x] Authenticated server worker endpoint, database lease, per-stage run ledger, checkpoint-first execution, settlement, incremental ingest, periodic audit/training, and server-side alert evaluation. External one-minute scheduler still must be configured; this code change does not enable it.
- [ ] Tables: models, validation_runs, model_events, error_logs, drift_alerts, education_posts, research_reviews, candles, kalshi_windows, worker_runs, data_quality
- [ ] Audit tab, Education tab, Reviews tab UIs
- [ ] Tests for new rules and scheduled-worker stages
- [x] Dashboard-active browser notifications: permission control, service-worker display, deduplicated new ENTER YES/NO alerts across assets, and optional alert tone. Not true push delivery after the dashboard is closed; paper-trade-change alerts are not implemented.
- [x] Server-side Telegram signal dispatcher: server-recomputed, validated ENTER signals only; persistent deduplication, private delivery ledger, and bounded retries. Requires fresh rotated Telegram secrets and a valid personal chat ID.
- [ ] True 24/7 alerts while the dashboard is closed: independent scheduled worker plus Web Push/VAPID subscription and delivery infrastructure.
- [ ] Stripe enablement: waits on the user's go-ahead. Built-in Stripe needs a paid plan; bring-your-own-keys works on Free. Nothing was enabled or changed.
- [ ] Publish the desk so the once-a-minute scheduled runs get the ingest/settle fixes; then watch several runs for fresh prices and no blocking settlement alarms.
- [ ] Price history is stale on the live site (newest stored candle ~105 min old; Coinbase historical requests keep being deferred, candlesFetched 0). Recent candles must win over history backfill until candles are current.
- [ ] No model exists yet: `models` is empty and training skips with "Insufficient history: 371/600 samples, 93/60 windows". Until a walk-forward validated model exists, every minute shows "Model not validated", so no ENTER signal and no Telegram alert can ever fire. The newest training run also reports ok=false.
