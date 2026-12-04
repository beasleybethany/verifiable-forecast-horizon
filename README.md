# Verifiable Forecast Horizon

Add kalshi api key for live and verifiable data for intelligent prediction signal forecasts

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://verifiable-forecast-horizon.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/1cb7e613-1ddc-4592-a1fd-e0751dc6d3f8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Trading setup

The public desk remains read-only; only the owner console can submit explicitly reviewed demo entries. Live order submission is hard-disabled by the research-only build, regardless of cloud secrets or `LIVE_TRADING_ARMED`. See [`docs/trading-setup.md`](docs/trading-setup.md) for the required secret names and safety rules.

## Independent research worker

The authenticated worker endpoint is documented in [`docs/independent-worker.md`](docs/independent-worker.md). It requires an independent one-minute scheduler and the server-side `LOVABLE_CRON_SECRET`. The endpoint does not initiate entries. It may submit reducing-only exits for filled positions that have an armed protection plan.
