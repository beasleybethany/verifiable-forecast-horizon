# Independent Horizon scheduler

This Cloudflare Worker runs the research worker on a one-minute schedule after the independent app is ready. It calls only `APP_ORIGIN/api/worker`, authenticates with the dedicated `FORECAST_CRON_SECRET`, and records a minimal run receipt in the attached D1 database. D1 stores scheduler status only; the application's research tables remain in the separate `horizon-observatory` Supabase project.

The Worker has a read-only `GET /healthz` endpoint. It does not expose a write route, follow redirects, retry a request, log response bodies or credentials, place orders, or use the Lovable endpoint. The checked-in cron schedule is intentionally empty until the independent application is deployed and authenticated.

## Activation

1. Deploy the full application to its separate Vercel project and verify the homepage and its live feed behavior.
2. Configure the independent Supabase URL, publishable key, and server-only service-role key in Vercel. The service-role key must be added directly through the hosting dashboard and must never be committed or pasted into chat.
3. Set the same newly generated `FORECAST_CRON_SECRET` as an encrypted secret on Vercel and Cloudflare. Set `APP_ORIGIN` in Cloudflare to the exact HTTPS origin of the new application, without a path, query, or fragment.
4. Make one authenticated worker request and confirm it returns HTTP 200 with `status: "ok"`. Check `/healthz` to confirm the D1 audit row was recorded.
5. Enable `* * * * *` in `wrangler.toml`, deploy the scheduler, and verify several consecutive successful runs before relying on collected history.

Keep all trading paths disabled. Missing secrets, invalid origins, stale inputs, partial responses, busy leases, or failed health gates must remain blocked. A scheduler run alone is not proof that a checkpoint was captured or that a signal is validated.

## Rollback

Remove the cron trigger and redeploy the Worker. Keep the application and original Lovable site unchanged. The D1 run log contains only timestamps, status codes, duration, and a short failure category.

## Spot-only operation during Kalshi throttling

Configure `COLLECTOR_MODE=spot` only after the authenticated
`POST /api/worker?mode=spot` returns HTTP 200 with `scope: "spot"` and all
five Coinbase assets have fresh stored candles. It collects exchange candles
without calling Kalshi, grading settlements, training, running protection,
or sending alerts. Spot receipts are not full-worker heartbeats. Do not
clear any signal gates based on a spot receipt. An omitted mode retains the
full worker. Unknown modes fail closed.

The explicit `paper` mode calls `/api/worker?mode=paper` and accepts only a
matching paper receipt. Spot collection still runs every minute. Kalshi capture
runs at minutes 3/6/9/12 for the prediction record and minute 11 for the single
paper decision per supported contract. Official settlement checks run on
separate five-minute ticks. The scope returns before protection or alert
delivery. Keep production on spot until paper mode and quote/settlement
behavior are verified. No database migration or trading credentials are needed.

Optional precision capture is off by default. In paper mode only,
`PAPER_PRECISE_CAPTURE=on` uses the preceding minute's scheduled invocation
to wait for each canonical boundary (:03/:06/:09/:12 relative to the
15-minute contract window), then calls the authenticated precision scope
with that boundary. The ordinary paper jobs continue independently.
The server rejects requests outside the original five-second window,
checks the lease and actual capture time, and never substitutes a prior
quote or backdates a result. The precision scope has no orders, alerts,
settlement writes, or spot-ingest path. A failed precision request is not
retried; ordinary scheduled capture accounts for missed marks.

Before calling this fixed in production, verify measured on-time,
before-close baseline observations over multiple market windows. Compare
them with actual missed rows; a successful HTTP response or rendered page
is not evidence of an on-time capture. To roll back the extra precision
requests, remove the opt-in flag without touching the ordinary schedule.
