# Independent hosting migration (staging only)

The existing Lovable build, live site, database and active scheduler are unchanged. The alternate Vite config uses the existing TanStack, React, Tailwind and Nitro dependencies without invoking the Lovable build wrapper. The initial target is a portable Node server proof; Cloudflare Workers is a separate adapter qualification step, not a completed deployment.

## Build and test

Run `bun install --frozen-lockfile` and `bunx vite build --config vite.independent.config.ts`. Use Node 22 to start `.output/server/index.mjs`. The GitHub workflow uses placeholder credentials and confirms the SSR homepage and rejection of unauthenticated worker requests. Do not attach a staging server to the production write-capable database.

## Cutover gates

1. Pass standalone build, existing CI, and an independent public smoke test.
2. Qualify the chosen hosting adapter and verify runtime compatibility, including node:crypto, SSR, server functions, and environment binding.
3. Obtain an authorized export of the actual Forecast database (project ref jlxbwbznrnmcaxexessp); do not reuse other projects. Restore into a dedicated owner-controlled database, compare row counts and evidence hashes, verify schema and access controls, and test backup restoration.
4. Reconfigure server secrets securely on the destination; public Supabase URL and publishable key alone are not sufficient. Never put service credentials, cron secrets, Kalshi keys, Telegram tokens or model provider keys into the repo or chat. Do not enable trading.
5. Keep the existing writer and scheduler active until a planned switch. Stage the independent scheduler disabled; cut over only one writer at a time with owner approval and reconciliation of the final delta. Confirm multiple consecutive scheduled runs and actual evidence capture.
6. Publish the independent host at a separate address, verify exact release identity, browser behavior, data and model evidence, then switch a user-owned domain only with authorization. Do not remove the original host until rollback is proven.

Rollback: retain the original host and data, disable the new scheduler before reactivating the original. Do not restore over newer production evidence without reconciliation.

References: https://nitro.build/docs/vite ; https://tanstack.com/start/latest/docs/framework/react/guide/hosting ; https://supabase.com/kb/troubleshooting/cant-access-supabase-project-lovable-cloud
