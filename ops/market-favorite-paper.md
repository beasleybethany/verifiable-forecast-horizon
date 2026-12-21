# Market-favorite benchmark (paper only)
This is a second ledger, not a Horizon prediction or a promise of a real fill.
It attempts one contract at minute 11 of each 15-minute window for the eight
dashboard series and four expanded crypto series. The higher bid/ask midpoint
chooses the side; the quote's ask plus the estimated standard taker fee is the
simulated entry cost, capped at $1 for one contract. The recorded observation
time is receipt time, not exchange order-book timestamp. No order request exists.
Spreads, fees and profit are simulations; the actual fee schedule or fill might differ.
Both sides need valid quotes, the contract must match its real window and rules,
and a snapshot may be at most four seconds old at capture. Skips and pending
entries are distinct. A missing worker invocation is not counted as a skip.
The worker uses existing Kalshi backoff and does not backfill missed paper entries.

A separate table and explicit public projection keep this data out of model
performance, signals, training, and settlement provenance inputs. Only the
identical ticker, window, rules/reference fingerprint and official finalized
YES/NO can score. The public Results view summarizes up to 500 latest attempts
and shows the 24 most recent rows. The current forecast timing and eligibility
rules do not change.

## Rollout after explicit production approval
Apply migration 0009 and verify its limited database grants on the independent
production database only after approval. Leave PAPER_MARKET_FAVORITE unset until
the release is green and the table and grants are confirmed. In paper mode (not
full or precise) opt in with PAPER_MARKET_FAVORITE=on on the Vercel worker target;
the existing Cloudflare cadence stays unchanged. Confirm worker receipts and
a rollover, inspect skips/fees, and verify at least one official grade. Verify
no regression to model-only rows or worker/quote health. Disable by removing
the feature switch and redeploying; preserve recorded history. Do not drop or
rewrite records to roll back. The disabled view does not read the new table.
