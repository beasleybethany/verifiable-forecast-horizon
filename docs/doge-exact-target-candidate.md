# DOGE exact official strike: prospective, review-only candidate

**Do not deploy this branch until model/settlement-window provenance is resolved and all seven release gates pass.**

Source evidence: 424 distinct finalized DOGE tickers in the production audit through
2026-12-31 17:43 UTC confirmed seven-digit custom floors matched official YES
subtitles and truncated toward zero to the six-digit top-level floor. BTC and ETH
had 2, SOL and XRP 4 digit metadata; their observed payloads had no custom floor.
Do not infer precision/rules for the other catalogued markets from these five.

This candidate carries validated exact decimal and scaled integer strings as a
versioned metadata envelope `inputs.targetReference`, without a schema migration
or mutation/backfill of prior records. New captures retain the compatible numeric
reference for the existing model. CSV retains its old captured reference column
and adds separate exact, precision, and source columns. UI renders exact decimal
strings rather than rounding them in current contract labels.

The settlement reconciler separately validates legacy and versioned cohorts.
Versioned captures require the same exact metadata as the finalized API record.
Legacy numeric reference values are never substituted or rewritten. An official
custom strike that contradicts legacy grade is quarantined. The existing unequal
near-tie quarantine remains intact; exact reported equality still requires a
genuine matching official YES payout. Settlement updates never include capture
reference, missed flag, or probabilities. Historical windows now use insert-ignore
and not replacement; mixed-cohort education posts are skipped.

**Remaining production blocker:** `kalshi_windows.strike` is an old double-
precision target used by training and cannot identify target lineage. Existing
window ingestion/repair still retain legacy numeric targets, and the settlement
worker intentionally keeps its window insert compatible with those historical
writers. This candidate must not be released while the training/promotion
pipeline could combine legacy window targets and new exact captured targets.
Review a strictly additive versioned exact-target representation for window
facts, new-window-only cutover, and migration compatibility with rollback. Do not
modify generated types or existing historical fields, or bypass the model
validation gates. Keep per-window/asset research evaluations separate and
reviewed before any promotion. This document is not a claim of all-series or
live production verification.

Additional release acceptance: the independent active-catalog sweep verified 17 current
series, but this resolver supports the five core crypto assets only. The remaining
12 active series require separately verified per-market target serialization and
conflict handling before claiming dynamic exact formatting across the catalog.
In particular, legacy non-DOGE fallback retains current behavior and is not
certification of fail-closed handling for all 21 series. The four unlisted series
remain unavailable; no assumptions about their actual contract precision.

## Research-only window-fact follow-up

The existing immutable facts suffice for a separate **shadow** dataset without
a migration: `kalshi_windows` preserves its original numeric reference;
`records.inputs.targetReference` carries exact, versioned capture evidence;
`oracle_audit.response` preserves the official finalized payload, including exact
custom price, decimal precision, settlement, and payout. The new
`research-target-lineage.ts` independently verifies and joins those three sources.
It never writes a row, trains/fits a model, invokes a worker, or changes production
eligibility, risk, fees, or promotion policy.

- A reviewed prospective cutover must be a UTC 15-minute **window start**.
  No cutover is selected or enabled here. Never infer one from old captures.
- Read-only exports must prove per-ticker capture and audit completeness through
  bounded pagination and independently checked exact counts. The helper requires
  explicit complete capture and audit ticker sets; absent proof excludes the
  entire ticker. Repeated official audit receipts are accepted only if identical.
- A ticker mixing legacy/exact capture references, metadata conflicts, duplicate
  identities, mismatched rules hash, conflicting official result/payout/expiry,
  invalid capture identity, partial exports, an exact marker before the reviewed
  boundary, or a legacy-only insert after the boundary is excluded from **both**
  datasets. No baseline/official result/old strike is overwritten.
- Build shadow feature samples only with one explicit target lineage. Score
  recorded predictions only for one lineage, asset, checkpoint and model version
  using their own timely observation and settled outcome. A matching exact target
  and model does not confer live approval; the proposed research scoring boundary
  can never return live authorization.
- Verified target metadata for 17 active series, two official finalized windows
  (34/34): BTC/ETH/BNB/WTI/Gold/Brent 2 decimals; SOL/XRP/ZEC/HYPE/NEAR 4;
  DOGE 7 (custom floor); Silver/Platinum/Palladium 3; Copper/NatGas 5.
  ADA/BCH/TON/Coffee remain unsupported by this parser until actual official
  metadata becomes available. This proves target-field precision, not forecasting
  efficacy or full-series settlement validation. Expanded-market production
  read paths are not wired by this follow-up.

### Deployment boundary that remains closed

No production integration is authorized. Before a release is even eligible:

1. Review the explicit cutover date and live active-contract metadata (finalized
   fixtures alone do not establish active metadata availability).
2. Use the existing evidence joins as a versioned, read-only fact source, or
   separately review a strictly additive nullable exact-target fact field/table
   if performance necessitates durable materialization. The source legacy
   `kalshi_windows` facts must stay insert-only; this patch requires no SQL
   schema change. An eventual new fact storage design must use an immutable
   ticker/version identity, RLS and existing service role, no public write grants,
   and safe old-code rollback without ever backfilling old captures.
3. Integrate complete capture/audit pagination in the training read path and
   require separate target provenance in model metadata before fitting/scoring.
   Current `train.server.ts` and `forecast.ts` still rely on unversioned model
   provenance; the exact-target cohort must remain research-only, and legacy
   models cannot be applied to it. Stored `review_stats` and UI aggregate metrics
   also require lineage-aware separation before publication. This follow-up is
   deliberately not wired into production entrypoints; do not deploy the draft
   as though these gates already exist there.
4. Validate unseen chronological windows separately by asset and checkpoint,
   with the existing gates unchanged and explicit user approval for any model
   promotion. Run all seven exact-HEAD release gates, inspect schema/rollback
   compatibility, and verify live post-deploy evidence if safely authorized.

For a real shadow export, run a read-only repeatable-read snapshot with a bounded
explicit UTC range (not an open-ended scan): choose unique
`kalshi_windows.ticker` rows, group exact counts for `records` and `oracle_audit`
on those ticker IDs, and page each by stable primary key within the same
snapshot. Include zero counts via a left join on the chosen tickers. Compare each
actual per-ticker count and ID uniqueness using
`completeResearchExportTickers`; do not infer completeness from an API limit or
a truncated response. Derive exact facts only from sanitized target fields and
rule hash; raw provider records remain server-only. A later release can use the
same bounded joins or a separately reviewed immutable fact materialization.
No SQL migration or scheduler is necessary for this offline proposal.
