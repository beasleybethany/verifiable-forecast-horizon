# Render standalone preview

Use a separate free Node web service, not the existing production writer.
Repository: beasleybethany/verifiable-forecast-horizon.
Branch: fix/exchange-stream-watchdog-20261204.
Build: bun install --frozen-lockfile && NITRO_PRESET=node-server bunx vite build --config vite.independent.config.ts
Start: HOST=0.0.0.0 node .output/server/index.mjs
Render supplies PORT and the HTTPS onrender.com subdomain.

Do not attach production service-role keys, worker credentials, Kalshi credentials,
or a second scheduler. Before making a preview public, inspect tracked environment
files for secrets and replace backend endpoints with isolated staging configuration.
Keep live execution hard-disabled and use no broker order submission.
Free hosting can sleep and is not suitable for the always-on minute worker.
Production cutover requires the existing independent hosting checklist, owner
approval of secrets and deployment, and green CI/Verify/Vercel checks.