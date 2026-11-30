# Vercel deploy (independent path)

The Lovable-hosted URL is currently unavailable. Use this path to publish the same app on Vercel while keeping the original Lovable build untouched.

## One-time import

1. Open https://vercel.com/new
2. Import the private GitHub repo `beasleybethany/verifiable-forecast-horizon` (grant Vercel access if prompted).
3. Framework preset: leave as **Other** (or let it detect). The committed `vercel.json` sets the correct commands.
4. Root directory: leave blank.
5. Build & Output settings are already in `vercel.json`:
   - Install: `bun install --frozen-lockfile`
   - Build: `bunx vite build --config vite.independent.config.ts`
   - Output: `.vercel/output` (Nitro Vercel preset)

## Required environment variables

Add these in the Vercel project → Settings → Environment Variables (Production + Preview):

| Name | Notes |
|------|--------|
| `VITE_SUPABASE_URL` | Public Supabase / Lovable Cloud URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key |
| `SUPABASE_URL` | Same as above (server) |
| `SUPABASE_PUBLISHABLE_KEY` | Same as above (server) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** – service role only |
| `LOVABLE_CRON_SECRET` | **Secret** – bearer token for `/api/worker` |
| Kalshi key material | Whatever the server expects for signed market reads (see `src/lib/kalshi.server.ts`) |

Never commit service-role, cron, or Kalshi private keys.

## After first deploy

- Confirm the homepage loads and shows the research desk.
- Confirm unauthenticated `POST /api/worker` returns 401.
- Point a one-minute scheduler (Vercel Cron, GitHub Actions, or external) at `https://<your-deployment>/api/worker` with the bearer token. Do not put the secret in the URL.
- Keep the original writer/scheduler active until you deliberately cut over (see the cutover gates in `ops/independent/README.md`).

## Local smoke

```sh
NITRO_PRESET=node-server bunx vite build --config vite.independent.config.ts
PORT=4173 node .output/server/index.mjs
```
