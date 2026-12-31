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
