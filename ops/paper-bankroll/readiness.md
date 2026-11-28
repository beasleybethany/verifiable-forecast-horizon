# Paper qualification and broker boundary

No order placement, cancellation, deposits, withdrawals or real-money ledger are implemented. This is a read-only research project. The paper qualification evaluator uses mock evidence in tests and is not wired to production data or a user-facing unlock. A passed assessment is never an execution authorization.

Evidence requirements: at least 300 distinct settled simulated positions over at least 60 days, net positive after fees and slippage, a positive dependence-aware lower confidence bound, validated out-of-sample calibration beating the baseline, fresh healthy ingestion and official settlements, and independently verified reconciliation with zero unresolved discrepancies. The evaluator accepts only explicitly supplied evidence; the caller must validate its provenance and coverage. A future integration must calculate these inputs from server records, not user-supplied flags. The two-minute health TTL is an assessment freshness limit, not a quote freshness threshold.

Kalshi docs confirm that the demo has mock funds and separate credentials (https://docs.kalshi.com/getting_started/demo_env). The existing production market-data client is not a demo adapter. A separate read-only owner-authorized account viewer would require an authenticated owner boundary and separately configured, least-privilege server credentials. Never expose account balances or positions on the public dashboard. No keys should be shared in chat or Git. The user funds and withdraws at Kalshi directly. No Stripe, custody, or payment endpoints.

No demo account request has been sent by this PR. Before any demo-only integration, verify isolated credentials, explicit demo-only host selection, owner authorization, sanitized errors, reconciliation and absence of production calls. This code does not implement broker interaction, real or simulated execution, risk sizing, or a kill switch. No live mode is exposed. No bankroll cap was specified; no amount is assumed or activated.

Rollback: revert the isolated commit. There is no migration or production data mutation.
