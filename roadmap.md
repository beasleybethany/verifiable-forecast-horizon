# Roadmap — Kalshi Edge Quant Desk (expanded spec)

- [ ] Rename to "Kalshi Edge Quant Desk", new subtitle, 4 top tabs (Live Terminal, Self-Improvement & Audit, Education & Post-Mortems, Research Reviews)
- [ ] Checkpoints at 3,5,6,7,9,11,12,13m; phases incl. Sample Checkpoints; Coinbase clock sync
- [ ] Features (sigma, mom3, mom5, RSI14, ema_gap, volratio, rem, z) + Gaussian baseline Φ(z)
- [ ] Per-asset logistic regression (C=0.5) + isotonic calibration, 5-fold walk-forward, promotion gate (Brier ≥0.002 better)
- [ ] NO SIGNAL breakers: unvalidated model, rules unverified, stale feeds, edge <5pp, live accuracy <50% (last 100, min 30), active drift alert
- [ ] Background worker every minute (around the clock): ingest candles + Kalshi settled windows, record checkpoints, settle, classify outcomes, audit, retrain, reviews; honest worker status pill
- [ ] Tables: models, validation_runs, model_events, error_logs, drift_alerts, education_posts, research_reviews, candles, kalshi_windows, worker_runs, data_quality
- [ ] Audit tab, Education tab, Reviews tab UIs
- [ ] Tests for new rules
- [ ] "Enable Lock-Screen Alerts" button: browser notification permission + playAlertChime/playAlertTone; useSignalNotifier fires a notification + tone on new ENTER signals (and paper trade changes)
