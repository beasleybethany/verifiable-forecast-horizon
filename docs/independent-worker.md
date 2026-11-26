# Independent research worker

The app exposes an authenticated, order-free worker endpoint:

- Method: `POST`
- Path: `/api/worker`
- Authentication: `Authorization: Bearer <LOVABLE_CRON_SECRET>`
- Runtime secret: `LOVABLE_CRON_SECRET` (server-side only; never put it in source control or browser code)

The endpoint acquires a database lease before running. It writes an individual `worker_runs` row for each stage and releases the lease after completion. The current lease table has no owner token or renewal RPC, so the worker uses a 180-second lease. After acquisition it reads the exact `locked_until` value and conditionally releases only when that value is unchanged; if the lease expires and a successor acquires it, the successor's new expiry prevents the earlier worker from releasing it. If the expiry cannot be read or the process crashes, the lease expires naturally. Do not shorten the lease without adding an atomic owner-token/renewal design.

## Pipeline order

1. Load current Kalshi markets, load signal guards, and record due checkpoints first.
2. Grade pending checkpoints against official finalized Kalshi results.
3. Incrementally ingest Coinbase one-minute candles and settled Kalshi windows.
4. Run the self-audit every five minutes.
5. Attempt due walk-forward model training every five minutes. The trainer itself enforces per-asset retry/retrain intervals and its promotion gates.
6. Evaluate the existing server-side Telegram signal gate only when checkpoint capture succeeded and the latest signal guards are available. If a training/guard refresh fails, alert dispatch is skipped rather than using potentially stale guards.

No stage places, edits, or cancels an order. A response of `busy` means another worker owns the lease; `partial` means one or more stages failed and the response uses HTTP 207; `ok` means all stages in that invocation succeeded. `alertsSkipped` explains when signal delivery was intentionally fail-closed.

## Scheduler requirement — not enabled by this code change

Configure an independent scheduler to POST to the deployed app URL plus `/api/worker` once per minute, with the bearer token stored as a scheduler secret. Do not put the token in a URL, query string, workflow file, or client-side code.

The project currently has a five-second checkpoint grace window. A one-minute schedule must invoke close to the minute boundary; ordinary five-minute schedulers are not sufficient for the checkpoint cadence. Checkpoint records use the completion timestamp of the full server evidence collection and re-evaluate the five-second grace against that timestamp; the worker's earlier scheduling timestamp is not treated as proof of capture. For server-side alerts, REST round-trip latency is used as a conservative proxy for feed freshness: slow (>4s) or missing critical Coinbase/Kraken responses force LOW quality and NO SIGNAL. The exchange responses do not expose a consistent provider quote timestamp, so this latency proxy does not prove upstream quote age. The existing dashboard polling remains a secondary active-session path, not a replacement for the independent scheduler. Market lookup and spot-evidence requests still take time, so the first live worker run must explicitly measure capture latency and missed-checkpoint rate before any accuracy claim.

The route is only active after this code is merged and deployed. This change does not configure a scheduler, create/rotate secrets, or publish the app.
