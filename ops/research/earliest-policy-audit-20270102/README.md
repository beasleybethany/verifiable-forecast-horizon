# Earliest eligible observed forecast policy — research only
Audit executed 2027-01-02 08:29–08:31 UTC. Freeze window: 2026-12-28 13:00 UTC to 2027-01-02 08:00 UTC. No writes, polling, model promotion, execution path, or credentials. This is **retrospective descriptive**, not independent prospective holdout/validated performance.

## Evidence and exact limitations
- Selection policy is first **on-time** canonical mark at 3/6/9/12 with non-null finite baseline p, no missed row, no duplicate/mixed contract, matching 15-minute timestamps and rule hash, at least two separately retained positive exchange trade prices with latency ≤4000ms and event age ≤4000ms at recorded capture.
- Select first eligible mark BEFORE outcome join; never advance to later mark to select a label. Score only where stored official result, rule hash, strike, times and settlement direction align with kalshi_windows and an oracle_audit receipt was available by frozen cutoff. Tie quarantine remains untouched.
- Legacy capture target lineage: DOGE top-level strike is known truncated vs official 7-decimal custom strike; even matching stored reference does not verify exact official target. DOGE is exploratory legacy only, no promotion, no relabeling. #356 must remain draft until prospective separately versioned exact cohorts and all validation gates; do not mix. Other series precision/mapping requires independent official verification before any production support.
- Stored baseline rows do not retain the exact Kalshi quote timestamp or both bid prices. Normalized two-ask proxy is **NOT** a verified midpoint and **NOT** fully reconstructible quote freshness. Market quote freshness was checked by capture code (checkpoint.server.ts around 171–175), but raw independent evidence is incomplete. No EV/PnL comparison from proxy; do not infer executable price or exact fees.
- Favorite paper observations near minute 11 use separately timestamped quotes and recorded settled outcomes. This measures availability only, not independent model validation; non-core raw oracle audits are unavailable.
- Catalog status is from last verified Dec31 public catalog (17 listed/4 unavailable: ADA, BCH, TON, COFFEE), not current active contract state. No inference of market openness from calendar slots. Five other listed commodities (BRENT,NATGAS,COPPER,PLATINUM,PALLADIUM) have no records in either lane; seven non-core listed markets have minute-11 paper only. All 16 non-core have no baseline model evidence.
- Compare earliest vs minute-12 Brier on same settlement windows only, where first eligible mark was <12; selected paired subset is NOT all windows. Report coverage separately; lower Brier means lower probability error. No claim of profitability or improvement based on retrospective scores. Per-mark table also reports paired Brier, logloss, binned ECE, count of wrong frozen ≥70%/≤30% high-confidence predictions; the confidence check is descriptive, not a new production threshold.
- Future experiment: pre-register exactly this first-eligible policy before prospective window, fixed date interval and exclusion rules (e.g. Jan2 09:00 UTC→Feb2 09:00 UTC); freeze source SHA and raw receipts before scoring, preserve unavailable rows and missing denominators, compute scores per asset × checkpoint plus per-window selection policy; require ≥200 independent windows per fixed bucket (and existing ≥600 paired-model/sample rules where applicable), 30 UTC-day blocks, 5000 seeded paired window-block bootstrap CIs at 98.33%, compare actual timestamp-verified market midpoint only when present, use existing exact fee math on authentic executable bid/ask only if available. No statistical or financial claims until evidence qualifies. No fresh quotes inferred from old snapshots, no new polling. Before a prospective full comparison can be judged, exact bid/ask observation timestamp lineage is required; consider isolated offline export/audit extension, separate approval for new live feed/model.
- Current sample does not cover every interval; denominator recorded rather than expected slots. Sample 4.8 days, far below 30 UTC-day blocks. Model status remains unvalidated.

## First mark policy and timing comparison
| Asset | First eligible / recorded | First at 3m | scored first | early vs 12m paired n | first Brier | 12m Brier |
|---|---:|---:|---:|---:|---:|---:|
| BTC | 450/452 | 325 | 437 | 305 | 0.198695 | 0.077869 |
| DOGE | 61/452 | 8 | 57 | 1 | 0.051962 | 0.002728 |
| ETH | 383/452 | 180 | 368 | 173 | 0.151424 | 0.061505 |
| SOL | 394/452 | 201 | 379 | 161 | 0.158004 | 0.061737 |
| XRP | 338/452 | 124 | 338 | 93 | 0.183283 | 0.069687 |

## Reuse
Execute the two SELECT-only SQL files in the existing authorized connected Supabase project. Never send them to a scheduler. JSON outputs preserve raw results, count and exact cutoff. No schema/migration changes. SQL/JSON hashes can be recomputed with sha256sum.

