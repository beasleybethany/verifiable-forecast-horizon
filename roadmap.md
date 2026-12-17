# Roadmap — Kalshi Edge Quant Desk (expanded spec)

## Current preview repair
- [x] Resolve reported TypeScript errors without changing trading behavior; related tests pass and preview reports build OK.
- [x] Verify existing repair commit `dab8116`; correct the mobile test locator and socket-policy assertion; full suite passes (71 files / 449 tests).
- [x] Production build and targeted lint pass; desktop and mobile-sized Chromium checks cover boot, navigation, chart rendering, injected API failures, retry and NO SIGNAL.
- [ ] Verify live candle ingestion, consecutive worker heartbeats and actual settlement outcomes after Lovable Cloud resumes; database is currently paused.
- [ ] Verify research model calibration and out-of-sample results using live records after Cloud resumes; no validation or promotion claimed.
- [ ] Complete real Safari testing and authorized production verification/release separately; publishing and the private audience remain untouched.

Current evidence and release blockers are recorded in `docs/PROJECT_STATE.md`. Older roadmap entries below are historical backlog, not authorization to enable execution.

## Phase 1 — Research quality (active)
- [x] Safe trading environment scaffold (`src/lib/desk/trading-env.ts`): research / paper / demo / live separation; demo never falls back to production; live off by default and owner-authenticated order submission behind an explicit arm flag.
- [x] Candle recovery selects the most-stale crypto asset first (oldest newest candle), with rotation only among equal-lag leaders, so lagging series catch up faster while recent-suffix recovery remains preferred when freshness is lost.
- [ ] Price history can still lag on the live site when Coinbase historical requests are deferred (429 cooldown) or the independent worker is not firing every minute. Operator must ensure scheduler + cooldown recovery.
- [ ] No validated production model yet: training can still report insufficient history (needs ≥600 samples and ≥60 windows with walk-forward gate). Until a model promotes, desk correctly shows NO SIGNAL / model not validated.
- [x] Published/deployed the current build (2026-11-30) so the once-a-minute scheduled worker can run against the live site.
- [ ] Watch several consecutive scheduled runs for fresh prices and no blocking settlement alarms.
- [ ] External one-minute scheduler must be configured by the owner (code does not enable it).

## Trading path (locked / staged)
- [x] Paper ledger pure accounting module exists (no broker I/O).
- [x] Paper readiness gates exist and always return `executionEnabled: false`.
- [x] Read-only demo balance adapter (separate demo host + credentials).
- [ ] Wire paper fills from validated ENTER signals into the paper ledger (still no real orders).
- [x] Owner-authenticated demo order path with isolated demo keys and immediate-or-cancel orders.
- [x] Server-side live order path behind separate live keys, `LIVE_TRADING_ARMED`, and a second owner confirmation. Paper qualification and risk-limit policy remain operator gates before live use.

## Product / UX
- [ ] Rename to "Kalshi Edge Quant Desk", new subtitle, 4 top tabs (Live Terminal, Self-Improvement & Audit, Education & Post-Mortems, Research Reviews)
- [ ] Audit tab, Education tab, Reviews tab UIs
- [ ] True 24/7 alerts while the dashboard is closed: independent scheduled worker plus Web Push/VAPID.

## Already in place
- [x] Switch the research assistant to Lovable AI.
- [x] Browser forecast receives per-source age and applies the four-second critical Coinbase/Kraken feed freshness gate.
- [x] Authenticated server worker endpoint, database lease, per-stage run ledger, checkpoint-first execution, settlement, incremental ingest, periodic audit/training, and server-side alert evaluation.
- [x] Dashboard-active browser notifications for ENTER signals.
- [x] Server-side Telegram signal dispatcher for validated ENTER signals only.
- [x] Features + Gaussian baseline Φ(z); logistic + isotonic walk-forward promotion gate in code.
- [x] NO SIGNAL breakers for unvalidated model, stale feeds, edge threshold, accuracy, drift (enforced in forecast engine).

## Secrets (owner-managed — never commit)
Required for signed market data (optional; public reads still work):
- `KALSHI_LIVE_API_KEY_ID` / `KALSHI_LIVE_PRIVATE_KEY`

Demo (optional, isolated):
- `KALSHI_DEMO_API_KEY_ID`
- `KALSHI_DEMO_PRIVATE_KEY`

Live arm (default off):
- `LIVE_TRADING_ARMED=false`

Worker:
- `LOVABLE_CRON_SECRET` (or equivalent bearer for `/api/worker`)

Never put private keys in the repo, chat, or client bundles.
