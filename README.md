# Horizon Observatory

Research-only Kalshi 15-minute market observatory for cryptocurrency and commodity contracts.

**Canonical production:** [Horizon Observatory on Render](https://horizon-observatory.onrender.com/)

## Research boundaries

Horizon records market evidence, indicative settlement probabilities and simulated paper results. It does not submit, edit or cancel live or demo exchange orders. Paper entries are simulations, not executed trades. Unvalidated models and experimental top-of-book research remain isolated.

Official results are reconciled from finalized Kalshi market records. Exchange spot prices are proxies, not official settlement indices. The four-second freshness gate is fail-closed: stale, missing or invalid required data produces WAIT / NO SIGNAL. Missed forecast checkpoints are never reconstructed.

## Local development

Use the repository's locked Bun dependencies and existing Node toolchain.

```sh
git clone https://github.com/beasleybethany/verifiable-forecast-horizon.git
cd verifiable-forecast-horizon
bun install --frozen-lockfile
bun run dev
```

```sh
bun run test
bunx tsc --noEmit
bun run lint
bun run build
```

Use existing integration, focused regression and mobile workflows as well. Software tests do not establish forecast accuracy or profitability.

## Production and research worker

Render is the canonical production host. Reuse its existing free infrastructure and authenticated research scheduler. Do not add duplicate schedules, expose credentials or use older hosting/execution descriptions as authorization to operate trading features. See [independent research worker](docs/independent-worker.md) for context.

Never commit API keys, passwords, private keys, bearer tokens or full secret environment files. Changes to credentials, permissions, billing, risk or fee policy, destructive migrations or promotion of research models require separate approval.

## Releases

Use scoped pull requests and exact-head CI/Verify, including integration, mobile accessibility and focused regression checks. Confirm the deployed commit and post-release evidence before declaring a release successful.

Project history and operational evidence are maintained in [project intelligence](docs/HORIZON_PROJECT_INTELLIGENCE.md) and [project state](docs/PROJECT_STATE.md). The recovery skill archive has been removed from the current tracked tree; prior committed history remains unchanged.
