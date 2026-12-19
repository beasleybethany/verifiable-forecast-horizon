# Independent Horizon hosting (staging)

The Lovable app and its database are preserved as-is. The independent build uses the existing TanStack Start, React, Tailwind, and Nitro application, with a Vercel deployment and a separately managed Supabase database. A Cloudflare Worker provides the one-minute scheduler; a small D1 database records scheduler receipts only.

## Current state

- The independent Vite/Nitro Node build completed locally.
- The local homepage smoke check returned HTTP 200 and contained the Horizon desk title.
- An unauthenticated `POST /api/worker` returned HTTP 401.
- The dedicated Supabase project `horizon-observatory` is active and has the project's schema, but its research tables are empty.
- The new Cloudflare D1 scheduler-health database is provisioned and its audit table is created.
- The Cloudflare scheduler code is staged with no active cron trigger.
- The independent Vercel deployment still needs the Vercel GitHub connection and environment setup. The server-only Supabase service-role key is not present in the local `.env`.

The existing app can display its public market and exchange feeds, but an empty database means there is no collected research history or validated forecast record. It must remain fail-closed and show **NO SIGNAL** until the data and model gates pass.

## Build and smoke

Install dependencies with `bun install --frozen-lockfile`. Build the portable server locally with:

```sh
NITRO_PRESET=node-server bunx vite build --config vite.independent.config.ts
PORT=4173 node .output/server/index.mjs
```

The smoke should confirm the homepage returns 200 and `POST /api/worker` without a bearer token returns 401. Use placeholder values only in local CI; never copy production keys into the repository.

## Cutover gates

1. Link the GitHub repository to a separate Vercel project and deploy the current main app with `vite.independent.config.ts`.
2. Configure the public URL/key and server-only service-role key for the dedicated `horizon-observatory` project in the hosting dashboard.
3. Generate one new cron bearer value and store it only as a Vercel secret and a Cloudflare Worker secret.
4. Set the independent Vercel origin in Cloudflare, send one authenticated worker request, verify an audit row in D1, then enable the one-minute cron.
5. Verify the worker can collect data without gaps, confirm the data timestamps and contract mappings, and wait for the model-validation gates to pass before displaying any signal.
6. Keep the Lovable host as rollback until the separate deployment has been observed through consecutive scheduled cycles.

No order submission is allowed. No signal is inferred from a successful deployment, live spot price, or a configured threshold. Free hosting has usage caps and can still have outages; this path removes the dependency on Lovable Cloud pausing, not every possible hosting failure.
