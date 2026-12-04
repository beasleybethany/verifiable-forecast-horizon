# Trading setup

The Forecast desk keeps credentials on the server. Never put a Kalshi private key in browser code, a public repository, a screenshot, or a chat message.

Add these values in Lovable Cloud Secrets when you are ready to connect an account:

- `KALSHI_DEMO_API_KEY_ID`
- `KALSHI_DEMO_PRIVATE_KEY`
- `KALSHI_LIVE_API_KEY_ID`
- `KALSHI_LIVE_PRIVATE_KEY`
- `LIVE_TRADING_ARMED` set to `true` only when live order submission is intentionally enabled

Demo and live credentials must be different. The server rejects a demo pair that matches either production alias. Every entry requires the configured owner’s Supabase sign-in, an exact current crypto 15-minute ticker, an immediate-or-cancel order, and a client order ID. Live entries also require at least one protective level. Live orders also require the explicit arm flag and a second confirmation in the owner console.

Stop loss and take profit are application-side protections: after a fill, the server stores an owner-only plan and the scheduled worker checks the current bid once per minute. A trigger submits a reducing-only immediate-or-cancel exit; it is not a native exchange stop order, so the worker must remain healthy and the account should retain independent risk limits. The order response is recorded only as a sanitized receipt. If a request times out after reaching Kalshi, do not retry until the order history has been checked with the returned client order ID.
