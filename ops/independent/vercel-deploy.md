# Independent Vercel deployment

This deploys the existing Horizon Observatory React desk from GitHub to a separate Vercel project. It does not modify the published Lovable site. Use the independent Vite/Nitro config; the site must not point at the paused Lovable database.

## Build

- Framework preset: Other
- Root directory: repository root
- Install command: `bun install --frozen-lockfile`
- Build command: `bunx vite build --config vite.independent.config.ts`
- Output directory: `.vercel/output`
- Node version: 22.x

The committed `vercel.json` contains these settings.

## Required environment variables

Set Production and Preview values through the Vercel dashboard. Values with a key icon are secrets.

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://ygmttnoyjusitcxjcleu.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Active publishable key for the dedicated `horizon-observatory` project |
| `SUPABASE_URL` | Same independent Supabase URL |
| `SUPABASE_PUBLISHABLE_KEY` | Same independent publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret.** Service-role key for the same project; server-only |
| `FORECAST_CRON_SECRET` | **Secret.** New random bearer value shared with the Cloudflare scheduler |
| `FORECAST_OWNER_USER_ID` | Auth user ID that is allowed to use owner-only controls |

Never commit a service-role key, cron secret, Kalshi private key, Telegram token, or model-provider key. The currently connected repository `.env` file contains only public Supabase settings and does not contain the new project's service-role key.

## Scheduler

Cloudflare handles the one-minute cadence because Vercel Hobby cron is limited to once per day. The scheduler's trigger remains disabled until the Vercel project is configured and its authenticated `POST /api/worker` succeeds. See [scheduler README](../scheduler/README.md).

## Data and model readiness

The independent Supabase project has the Horizon schema but no research rows. It is separate from Lovable Cloud. The app can show live public market observations while history is collected; it must continue to display **NO SIGNAL** until the existing freshness, contract-rule, validated-model, worker-health, and edge gates all pass. Do not copy fabricated samples or claim a performance record.

Run a standalone smoke locally with `NITRO_PRESET=node-server`. A successful page response is not evidence that the database is configured, candles are fresh, or a forecast is validated.
