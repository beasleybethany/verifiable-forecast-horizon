# Trading setup

The Forecast desk keeps credentials on the server. Never put a Kalshi private key in browser code, a public repository, a screenshot, or a chat message.

Add these values in Lovable Cloud Secrets when you are ready to connect an account:

- `KALSHI_DEMO_API_KEY_ID`
- `KALSHI_DEMO_PRIVATE_KEY`
- `KALSHI_LIVE_API_KEY_ID`
- `KALSHI_LIVE_PRIVATE_KEY`
- `LIVE_TRADING_ARMED` must remain `false` or absent. This research-only build hard-disables live order submission even if a cloud secret is changed.

Demo and live credentials must be different. The server rejects a demo pair that matches either production alias. Every entry requires the configured owner’s Supabase sign-in, an exact current crypto 15-minute ticker, a signed quote preflight, a current open/active market, a bid/ask spread no wider than 10¢, an immediate-or-cancel order, and a client order ID. The entry gate allows at most 10 contracts, a $25 position cost, five open positions, and $8 of normal-stop risk per trade. New entries are blocked after $50 of realized losses in the current UTC day. Live entries additionally require the explicit arm flag, a second confirmation in the owner console, and explicit stop-loss and take-profit levels.

Stop loss and take profit are application-side protections: after a fill, the server stores an owner-only plan and the scheduled worker checks the current bid once per minute. Each plan records a hard stop, two-poll stop-loss confirmation, high-water mark, 20% trailing stop, quote latency, and realized P&L. A trigger submits a reducing-only immediate-or-cancel exit; it is not a native exchange stop order, so the worker must remain healthy and the account should retain independent risk limits. Partial fills are retried safely and realized P&L is accumulated in the plan. Demo orders with blank levels use conservative 30%/50% defaults; live orders must specify both levels.

The bot script supplied in chat is not run as a second process. Its safe ideas are consolidated into the website’s server-side order gate and minute worker so the dashboard, database, and execution path cannot disagree. If a request times out after reaching Kalshi, do not retry until the order history has been checked with the returned client order ID.
