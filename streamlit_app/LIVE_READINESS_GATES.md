# Live Trading Production-Readiness Gate

LIVE EXECUTION: DISABLED

The system must not be designated, enabled, or represented as a live trading system until it has independently validated venue adapters, exact exchange semantics, authentication and credential security, reconnect and recovery behavior, rate-limit handling, full order-book reconstruction and sequence continuity, settlement reconciliation, risk controls, paper-trading performance, and independent out-of-sample evidence.

A live trading designation requires all readiness gates to pass, be independently reviewed, and remain continuously monitored.

A profitable backtest, a working API client, or successful paper orders alone do not authorize live execution.

## Required live-readiness gates

- Venue adapter: market discovery, market data, order status, positions, and settlements must map correctly into internal identifiers; evidence requires recorded fixtures, contract tests, and reconciliation output.
- Exchange semantics: YES/NO sides, integer prices/ticks, executable bid/ask behavior, order states, partial fills, cancels, rejects, expiration, fees, and resolution rules must be explicitly modeled and tested.
- Authentication security: credentials must never be stored in code, SQLite, dashboards, logs, shell history, or raw-message quarantine. Use isolated secret injection, least privilege, and documented rotation/revocation.
- Reconnect and recovery: disconnects, restart recovery, duplicate delivery, and replay boundaries must not create an invalid book or duplicate order.
- Rate limiting: authenticated requests must be throttled against the venue's current limits; 429 handling must back off safely and must never blindly retry orders.
- Book reconstruction: tradable state requires a valid snapshot followed by continuous ordered deltas and freshness/consistency validation.
- Settlement reconciliation: final positions and outcomes must reconcile to authoritative venue settlement records with zero unexplained differences.
- Risk controls: hard exposure, order-size, loss, stale-data, duplicate-order, and circuit-breaker limits must be enforced outside model logic.
- Paper trading: end-to-end signals, simulated orders/fills, fees, P&L, reconnects, and incidents must be observed over meaningful market conditions.
- Independent OOS evidence: model, feature, and cost specifications must be locked, point-in-time, and evaluated on unseen settlements with immutable manifests and fold-level outputs.

## Exact exchange semantics

The adapter must explicitly model:
- contract lifecycle and market status;
- integer price/tick rules;
- quoted bid vs quoted ask vs limit price vs executed fill;
- YES and NO as separately executable sides;
- order states: accepted, resting, partially filled, filled, cancelled, rejected, expired, unknown/reconciliation-required;
- unique client order identity and idempotent recovery;
- fee schedules and version changes;
- authoritative settlement, void, and correction handling.

## Hard runtime invariant

BOOK_VALID = true only after:
1. A complete venue snapshot has been accepted.
2. Every subsequent delta has a continuous, expected sequence.
3. The local book passes bid/ask and price-level validation.
4. Book age is within the configured maximum freshness threshold.

Any disconnect, parser error, sequence regression, sequence gap, or stale-book threshold breach sets BOOK_VALID = false immediately.

When BOOK_VALID = false:
- New trading signals are blocked.
- Existing orders are reconciled through the venue order-status endpoint.
- The adapter reconnects and obtains a new complete snapshot.
- Trading remains blocked until continuity is re-established.

## Credential boundary

Research/dashboard process:
- SQLite read-only
- no credentials
- no network trading endpoints
- no order-routing capability

Recorder/market-data process:
- market-data credentials only if required
- append-only evidence writes
- cannot submit orders

Execution process:
- separate runtime and secrets boundary
- explicitly disabled by default
- signing credentials only after all readiness gates pass
- independent order/fill/reconciliation ledger

## Current status

LIVE EXECUTION: DISABLED
VENUE ADAPTER: NOT VERIFIED
EXCHANGE SEMANTICS: NOT VERIFIED
AUTH/CREDENTIAL SECURITY: NOT VERIFIED
RECONNECT/RECOVERY: NOT VERIFIED
RATE LIMIT HANDLING: NOT VERIFIED
BOOK RECONSTRUCTION: NOT VERIFIED
SETTLEMENT RECONCILIATION: NOT VERIFIED
RISK CONTROLS: NOT VERIFIED
PAPER TRADING: NOT VERIFIED
INDEPENDENT OOS EVIDENCE: NOT VERIFIED
RESEARCH EDGE: UNPROVEN
