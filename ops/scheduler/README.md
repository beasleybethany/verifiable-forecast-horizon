# Independent scheduler (staged, not activated)

This standalone Cloudflare Worker calls the production research endpoint without an open browser. It never places orders and has no public HTTP handler. Its source and configuration are versioned in GitHub independently of the Lovable app. No additional app dependency is required.

## Activation

1. Verify the production Lovable build includes the authenticated POST /api/worker route.
2. Provision only the dedicated scheduler worker from this directory using Wrangler. Do not modify unrelated Workers. The checked-in configuration has no active cron triggers and disables public worker URLs.
3. Configure the same current LOVABLE_CRON_SECRET used by Lovable as an encrypted Worker secret, using the dashboard or interactive `wrangler secret put LOVABLE_CRON_SECRET --config ops/scheduler/wrangler.toml`. Do not put the value in GitHub files, issue text, URLs, logs or chat. If rotation is necessary, follow the existing authentication approval process.
4. After confirming the credential is configured, enable the one-minute cron expression `* * * * *` in this versioned configuration through a reviewed GitHub change, deploy that configuration, and inspect scheduled events.
5. Confirm consecutive new rows with task=checkpoint and trigger=scheduled-http, actual capture timestamps, official settlement results and other pipeline stages. A successful scheduler event is not proof of an on-time checkpoint. Measure scheduler delay and evidence completion latency, keeping the existing five-second capture grace unchanged.

The dispatcher treats HTTP 207, busy leases, missing credentials, invalid JSON and non-200 responses as failed scheduler events. It never follows redirects or retries a request; response bodies and credentials are not logged. It times out after 180 seconds. A timeout does not prove the server stopped; the existing database lease remains authoritative.

## Rollback

Disable cron triggers in the versioned configuration and redeploy. Confirm scheduled events cease. Leave app code, historical records and database permissions unchanged.

References: https://developers.cloudflare.com/workers/configuration/cron-triggers/ and https://developers.cloudflare.com/workers/configuration/secrets/
