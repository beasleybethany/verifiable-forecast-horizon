# Horizon Observatory: bounded shared public market-data pilot

**Not part of the production signal or worker pipeline.** This isolated Cloudflare
Durable Object tests a future shared source without touching owner credentials,
existing jobs, Supabase tables, paper forecasts, alerts, fee logic, validation, or orders.

## Scope and free-tier budget

A single named SQLite-backed Durable Object opens one public Coinbase, Kraken,
and supplementary Bitstamp trade socket. Every asset/venue event retains its
exchange timestamp and receipt timestamp. Both required exchanges must have
nonfuture events at most four seconds old and pass the existing strict 0.15%
spread gate before a composite is exposed. No candle or proxy is used as the
official settlement price. Heartbeats are not valid trades.

A separate public Kalshi **REST** research reader inside that same object
coalesces exact-series requests, preserves the original receipt timestamp, expires
the cache within one second or at a minute/contract boundary, rejects ambiguous
or expired contracts, and blocks every subsequent series during a shared cooldown.
Only BTC/ETH/SOL/XRP/DOGE series are allowed. It sends no API key or signed account
requests, uses no order endpoints, and limits the pilot to 120 upstream quote
requests. Additional assets and authenticated Kalshi WebSockets are deliberately not
included. No production fallback uses this service.

As of Dec 22, 2026, [Cloudflare's Durable Objects free tier](https://developers.cloudflare.com/durable-objects/platform/pricing/)
includes 100,000 requests and 13,000 GB-s per day, and only SQLite-backed Durable
Objects. [Outbound WebSockets do not hibernate](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).
One continuously active 128 MB object would use roughly 11,059 GB-s/day, before
other objects or traffic. This is **not proof** of an affordable or uninterrupted
24/7 stream. Cloudflare's free quotas are account-wide, high message volumes may
exhaust limits, and connections can be interrupted by eviction or platform updates.

Therefore this code allows at most **one 5-minute pilot per UTC day**, about 38.4
GB-s of nominal active time, plus request/message overhead. A durable date
reservation is written before any connections are opened. The pilot shuts down
automatically and cannot restart automatically after disconnection of the object.
It has no recurring alarms or cron schedule. Test per-provider messages/attempts,
freshness, shared quote cache receipts and account usage before even proposing a
24-hour activation. The known actual account plan and existing account usage must
be checked first; the free allowances do not prove remaining account headroom.
No paid subscription or plan change is needed or authorized.

## Test and deployment gates

- `tsc -p ops/market-stream/tsconfig.json --noEmit`
- `vitest run src/lib/desk/market-stream-pilot.test.ts`
- `wrangler deploy --config ops/market-stream/wrangler.toml --dry-run`
- The production repo's regular typecheck, tests, lint and build.
- In a local Workerd runtime, verify disabled/unauthorized ingress fails closed,
  one fixed named object, and the once-per-day limit survives object changes.
- **Do not activate remotely** until the correct Cloudflare plan and free allowance
  are confirmed, the owner authorizes a new isolated encrypted secret
  `MARKET_STREAM_PILOT_SECRET`, and the separate staged host is verified. Do not
  reuse cron, Supabase, Telegram, Kalshi or other credentials. No credentials in source,
  URLs, logs or messages. Worker starts disabled and has no public workers.dev URL
  or preview URLs. Set `MARKET_STREAM_PILOT_ENABLED=on` only in the isolated
  staged configuration for the approved bounded trial.

The only authenticated routes are POST /pilot/start, POST /pilot/stop,
GET /pilot/snapshot and GET /pilot/quote?series=KXBTC15M (or a different configured
core series). All other routes and unsigned requests return 404. The snapshot
contains raw research timestamps, connection states and current proxy composition,
not a forecast, recommendation or settlement. A successful HTTP response is not
evidence of healthy upstream feeds.

## Verification and rollback

For a live five-minute stage trial: log properly sanitized duration, count of
fresh per-asset observations, reconnects, missing sources and duplicate/429
behavior. Stop manually early if quota pressure or unintended traffic is observed.
Check five minute expiry (inactive, no healthy sources). Confirm the existing
scheduler, Supabase candles and paper-only settings unchanged. If the platform
cannot maintain the outgoing socket, report that limitation. Do not treat
a short trial as 24/7 reliability. To roll back, POST /pilot/stop, turn off
`MARKET_STREAM_PILOT_ENABLED` in staging, and remove any isolated route.
No production configuration or app source needs changing for rollback.

A separate integration PR is required after a successful live trial. It must keep
the existing four-second freshness, official rule verification, entry-window,
fee, model-validation and paper execution locks. Independent official settlement
and trained-model evidence remain mandatory.

### Private, one-shot fallback if workers.dev ingress is inaccessible

The optional `scheduled` handler is disabled unless an approved stage has an
absolute `MARKET_STREAM_PILOT_RUN_AT` UTC millisecond timestamp. It accepts only
that exact scheduled occurrence within 60 seconds of the specified time, with
the isolated secret and enabled flag present. It invokes the same fixed Durable
Object by an internal service binding, with no public URL. It reserves the same
single daily pilot and does not restart if denied. While active, it records up
to ten bounded, sanitized samples of actual feed health/ages and duplicate
same-series quote requests, without logging secret values or market prices.
It stops and checks the stage after five minutes. Keep this handler off at
all other times, and explicitly remove the temporary cron after the trial.
An accidentally retained cron cannot authorize another date or occurrence.

A single explicitly approved test may enable stage-only Worker Logs (no log
destinations beyond Cloudflare), under the free account allowance. The
read-only telemetry verifier should filter to this stage and this trial window.
A scheduled-trigger receipt alone is not evidence of upstream connections.
